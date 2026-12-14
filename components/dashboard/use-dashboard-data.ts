"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { calculateHealth } from "@/lib/scoring/health";
import { ENABLE_HISTORY } from "@/lib/config/features";
import { createReportUrl, parseReportSearch } from "@/lib/validation/report";
import { parseRepositoryInput } from "@/lib/validation/repository";
import type { HealthScore, HistoricalResponsivenessPoint, RepositoryAnalysis } from "@/types";
import {
  fetchRepositoryAnalysis,
  initialRepo,
  parseHistory,
  readHistorySnapshot,
  subscribeToHistory,
  type Period,
} from "./formatters";

export function useDashboardData() {
  const [repoInput, setRepoInput] = useState(initialRepo);
  const [analysis, setAnalysis] = useState<RepositoryAnalysis | null>(null);
  const [health, setHealth] = useState<HealthScore | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<Period>(12);
  const [compareInput, setCompareInput] = useState("");
  const [comparison, setComparison] = useState<RepositoryAnalysis[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState("");
  const [copyFeedback, setCopyFeedback] = useState("");
  const [historyResult, setHistoryResult] = useState<{
    repository: string;
    items: HistoricalResponsivenessPoint[];
    persistent: boolean;
  } | null>(null);

  const historyData = useSyncExternalStore(subscribeToHistory, readHistorySnapshot, () => "[]");
  const history = useMemo(() => parseHistory(historyData), [historyData]);

  const loadRepository = useCallback(async (value: string): Promise<RepositoryAnalysis | null> => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchRepositoryAnalysis(value);
      setAnalysis(result);
      setHealth(calculateHealth(result));
      setRepoInput(result.repository.full_name);
      if (typeof window !== "undefined") {
        const nextHistory = [
          result.repository.full_name,
          ...parseHistory(localStorage.getItem("pulse-history") ?? "[]").filter(
            (name) => name.toLowerCase() !== result.repository.full_name.toLowerCase(),
          ),
        ].slice(0, 8);
        localStorage.setItem("pulse-history", JSON.stringify(nextHistory));
        window.dispatchEvent(new Event("pulse-history-change"));
      }
      return result;
    } catch (reason) {
      setError(
        reason instanceof Error && reason.name === "ZodError"
          ? "Enter a repository as owner/name or paste its GitHub URL."
          : reason instanceof Error
            ? reason.message
            : "Something went wrong while loading this repository.",
      );
      setAnalysis(null);
      setHealth(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const restoreReport = async () => {
      const report = parseReportSearch(window.location.search);
      setPeriod(report.period);
      setComparison([]);
      setCompareError("");
      const primary = await loadRepository(report.repository);
      if (!active || !primary) return;
      const results = await Promise.all(
        report.comparisons.map(async (repository) => {
          try {
            return await fetchRepositoryAnalysis(repository);
          } catch (reason) {
            if (active) setCompareError(reason instanceof Error ? reason.message : "Could not restore a comparison.");
            return null;
          }
        }),
      );
      if (active) setComparison(results.filter((item): item is RepositoryAnalysis => item !== null));
    };
    void restoreReport();
    const handlePopState = () => void restoreReport();
    window.addEventListener("popstate", handlePopState);
    return () => {
      active = false;
      window.removeEventListener("popstate", handlePopState);
    };
  }, [loadRepository]);

  const historyRepository = ENABLE_HISTORY ? analysis?.repository.full_name : undefined;
  useEffect(() => {
    if (!ENABLE_HISTORY || !historyRepository) return;
    let active = true;
    void fetch(`/api/history?repo=${encodeURIComponent(historyRepository)}`)
      .then(async (response) => (response.ok ? response.json() : { items: [], persistent: false }))
      .then((result: { items?: HistoricalResponsivenessPoint[]; persistent?: boolean }) => {
        if (!active) return;
        setHistoryResult({
          repository: historyRepository,
          items: result.items ?? [],
          persistent: result.persistent ?? false,
        });
      })
      .catch(() => {
        if (active) setHistoryResult({ repository: historyRepository, items: [], persistent: false });
      });
    return () => {
      active = false;
    };
  }, [historyRepository]);

  function pushReportUrl(repository: string, comparisons: string[], selectedPeriod = period) {
    window.history.pushState(null, "", createReportUrl(repository, comparisons, selectedPeriod));
  }

  async function selectRepository(value: string) {
    const result = await loadRepository(value);
    if (result) {
      setComparison([]);
      pushReportUrl(result.repository.full_name, []);
    }
    return result;
  }

  async function submitRepositorySearch() {
    await selectRepository(repoInput);
  }

  function changePeriod(weeks: Period) {
    setPeriod(weeks);
    if (analysis) {
      pushReportUrl(
        analysis.repository.full_name,
        comparison.map((item) => item.repository.full_name),
        weeks,
      );
    }
  }

  async function copyReportLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyFeedback("Report link copied.");
    } catch {
      setCopyFeedback("Could not copy report link.");
    }
    window.setTimeout(() => setCopyFeedback(""), 3000);
  }

  const allCompared = [...(analysis ? [analysis] : []), ...comparison].slice(0, 3);

  async function addComparison(overrideInput?: string) {
    const raw = overrideInput ?? compareInput;
    let clean: string;
    try {
      clean = parseRepositoryInput(raw);
    } catch {
      setCompareError("Use a public repository in owner/repository format.");
      return;
    }
    if (allCompared.some((item) => item.repository.full_name.toLowerCase() === clean.toLowerCase())) return;
    if (allCompared.length >= 3) {
      setCompareError("Compare up to three repositories, including the current repository.");
      return;
    }
    setCompareLoading(true);
    setCompareError("");
    try {
      const result = await fetchRepositoryAnalysis(clean);
      const next = [...comparison, result].slice(0, 2);
      setComparison(next);
      pushReportUrl(
        analysis?.repository.full_name ?? initialRepo,
        next.map((item) => item.repository.full_name),
      );
      if (!overrideInput) setCompareInput("");
    } catch (reason) {
      setCompareError(reason instanceof Error ? reason.message : "Comparison failed.");
    } finally {
      setCompareLoading(false);
    }
  }

  async function loadBenchmarkPreset(repos: string[]) {
    if (!repos.length) return;
    setCompareLoading(true);
    setCompareError("");
    try {
      const [primaryRepo, ...compareRepos] = repos.slice(0, 3);
      const primary = await loadRepository(primaryRepo);
      if (!primary) return;
      const results = await Promise.all(
        compareRepos.map(async (repo) => {
          try {
            return await fetchRepositoryAnalysis(repo);
          } catch {
            return null;
          }
        }),
      );
      const valid = results.filter((item): item is RepositoryAnalysis => item !== null);
      setComparison(valid);
      pushReportUrl(
        primary.repository.full_name,
        valid.map((item) => item.repository.full_name),
      );
    } finally {
      setCompareLoading(false);
    }
  }

  const relevantHistory =
    analysis && historyResult?.repository.toLowerCase() === analysis.repository.full_name.toLowerCase()
      ? historyResult
      : null;

  return {
    repoInput,
    setRepoInput,
    analysis,
    health,
    loading,
    error,
    period,
    changePeriod,
    history,
    compareInput,
    setCompareInput,
    comparison,
    allCompared,
    compareLoading,
    compareError,
    copyFeedback,
    loadRepository,
    selectRepository,
    submitRepositorySearch,
    addComparison,
    loadBenchmarkPreset,
    copyReportLink,
    historyItems: relevantHistory?.items ?? [],
    historyPersistent: relevantHistory?.persistent ?? false,
  };
}
