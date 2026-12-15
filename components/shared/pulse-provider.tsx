"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AssistantWaveState } from "@/components/assistant/assistant-wave";
import type { AssistantMessage } from "@/components/assistant/pulse-assistant-panel";
import { runAssistantTurn } from "@/lib/assistant/assistant-engine";

const CommandPalette = dynamic(
  () => import("@/components/dashboard/command-palette").then((m) => m.CommandPalette),
  { ssr: false },
);
import { normalizeConversationTurns } from "@/lib/assistant/conversation";
import { assistantModelManager } from "@/lib/assistant/model-manager";
import { FloatingAssistant } from "@/components/dashboard/floating-assistant";
import {
  fetchRepositoryAnalysis,
  getSessionGitHubToken,
  initialRepo,
  parseHistory,
  readHistorySnapshot,
  subscribeToHistory,
  type NavItem,
  type Period,
  type RateLimitSnapshot,
} from "@/components/dashboard/formatters";
import { SignatureCursor } from "@/components/dashboard/signature-cursor";
import { TokenModal } from "@/components/dashboard/token-modal";
import { useReducedMotion } from "@/components/dashboard/use-reduced-motion";
import { calculateHealth } from "@/lib/scoring/health";
import { parseReportSearch } from "@/lib/validation/report";
import { parseRepositoryInput } from "@/lib/validation/repository";
import type {
  HealthScore,
  IssueDetail,
  IssueSummary,
  RepositoryAnalysis,
} from "@/types";

type TransitionPhase = "idle" | "intent" | "dissolve" | "reveal" | "reverse";

interface GhostRect {
  top: number;
  left: number;
  width: number;
  height: number;
  value: string;
}

interface PulseContextValue {
  dark: boolean;
  toggleTheme: () => void;
  collapsed: boolean;
  toggleCollapsed: () => void;
  hasSessionToken: boolean;
  rateLimitInfo: RateLimitSnapshot | null;
  openCommandPalette: () => void;
  openTokenModal: () => void;
  repoInput: string;
  setRepoInput: (value: string) => void;
  analysis: RepositoryAnalysis | null;
  health: HealthScore | null;
  loading: boolean;
  error: string;
  period: Period;
  changePeriod: (weeks: Period) => void;
  history: string[];
  compareInput: string;
  setCompareInput: (value: string) => void;
  comparison: RepositoryAnalysis[];
  allCompared: RepositoryAnalysis[];
  compareLoading: boolean;
  compareError: string;
  copyFeedback: string;
  loadRepository: (value: string, options?: { refresh?: boolean }) => Promise<RepositoryAnalysis | null>;
  selectRepository: (value: string, targetRoute?: string) => Promise<RepositoryAnalysis | null>;
  addComparison: (overrideInput?: string) => Promise<void>;
  removeComparison: (fullName: string) => void;
  loadBenchmarkPreset: (repos: string[]) => Promise<void>;
  copyReportLink: () => Promise<void>;
  transitionPhase: TransitionPhase;
  enterDashboard: (options?: {
    route?: string;
    repository?: string;
    sourceElement?: HTMLElement | null;
  }) => void;
  returnToLanding: () => void;
  registerDashboardSearch: (el: HTMLElement | null) => void;
  navigateSection: (section: NavItem) => void;
  assistantMessages: AssistantMessage[];
  assistantDraft: string;
  setAssistantDraft: (value: string) => void;
  assistantBusy: boolean;
  assistantStatus: string;
  assistantWaveState: AssistantWaveState;
  floatingAssistantOpen: boolean;
  setFloatingAssistantOpen: (open: boolean) => void;
  attachedIssue: IssueDetail | null;
  attachIssueToAssistant: (issue: IssueDetail | IssueSummary) => Promise<IssueDetail | null>;
  clearAttachedIssue: () => void;
  openAssistantWithIssue: (issue: IssueDetail | IssueSummary, initialPrompt?: string) => Promise<void>;
  attachedArchitecture: { label: string; summary: string; files: string[] } | null;
  clearAttachedArchitecture: () => void;
  openAssistantWithArchitecture: (
    ctx: { label: string; summary: string; files: string[] },
    initialPrompt?: string,
  ) => void;
  recommendedIssues: IssueSummary[];
  submitAssistantQuestion: (rawQuestion?: string, issueOverride?: IssueDetail | null) => Promise<void>;
  stopAssistantGeneration: () => void;
  regenerateAssistantLast: () => void;
  clearAssistantConversation: () => void;
}

const PulseContext = createContext<PulseContextValue | null>(null);

const sectionRoutes: Record<NavItem, string> = {
  Overview: "/dashboard",
  Analytics: "/dashboard/analytics",
  Architecture: "/dashboard/architecture",
  Contributors: "/dashboard/contributors",
  Issues: "/dashboard/issues",
  Releases: "/dashboard/releases",
  Compare: "/dashboard/compare",
  History: "/dashboard/analytics",
  Settings: "/dashboard/settings",
};

function subscribeToCursor(callback: () => void) {
  window.addEventListener("pulse-cursor-change", callback);
  return () => window.removeEventListener("pulse-cursor-change", callback);
}

function readCursorSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem("pulse-cursor") !== "off";
}

function subscribeToToken(callback: () => void) {
  window.addEventListener("pulse-token-change", callback);
  return () => window.removeEventListener("pulse-token-change", callback);
}

function buildDashboardUrl(
  route: string,
  repository: string,
  comparisons: string[],
  period: Period,
): string {
  const [pathname, hash] = route.split("#");
  const params = new URLSearchParams();
  params.set("repo", repository);
  if (comparisons.length) params.set("compare", comparisons.join(","));
  if (period !== 12) params.set("period", String(period));
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
}

export function usePulse() {
  const ctx = useContext(PulseContext);
  if (!ctx) throw new Error("usePulse must be used within PulseProvider");
  return ctx;
}

export function PulseProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();

  const [dark, setDark] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);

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
  const [rateLimitInfo, setRateLimitInfo] = useState<RateLimitSnapshot | null>(null);

  const [transitionPhase, setTransitionPhase] = useState<TransitionPhase>("idle");
  const [ghostRect, setGhostRect] = useState<GhostRect | null>(null);
  const dashboardSearchEl = useRef<HTMLElement | null>(null);
  const activeRequestId = useRef(0);
  const repoAbortRef = useRef<AbortController | null>(null);
  const inFlightRepoRef = useRef<{ key: string; promise: Promise<RepositoryAnalysis | null> } | null>(null);
  const transitionTimer = useRef<number | null>(null);
  const analysisRef = useRef<RepositoryAnalysis | null>(null);
  const comparisonLenRef = useRef(0);

  // Shared Pulse AI conversation state across Floating & /dashboard/ai
  const [assistantConversations, setAssistantConversations] = useState<
    Record<string, AssistantMessage[]>
  >({});
  const [assistantDraft, setAssistantDraft] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantStatus, setAssistantStatus] = useState("");
  const [assistantWaveState, setAssistantWaveState] = useState<AssistantWaveState>("idle");
  const [floatingAssistantOpen, setFloatingAssistantOpen] = useState(false);
  const [attachedIssuesByRepo, setAttachedIssuesByRepo] = useState<
    Record<string, IssueDetail | null>
  >({});
  const [attachedArchByRepo, setAttachedArchByRepo] = useState<
    Record<string, { label: string; summary: string; files: string[] } | null>
  >({});
  const [recommendedIssuesByRepo, setRecommendedIssuesByRepo] = useState<
    Record<string, IssueSummary[]>
  >({});
  const assistantAbortRef = useRef<AbortController | null>(null);
  const assistantReqSeqRef = useRef(0);
  const assistantRepoKey = analysis?.repository.full_name.toLowerCase() ?? "__none__";
  const attachedIssue = attachedIssuesByRepo[assistantRepoKey] ?? null;
  const attachedArchitecture = attachedArchByRepo[assistantRepoKey] ?? null;
  const recommendedIssues = useMemo(
    () => recommendedIssuesByRepo[assistantRepoKey] ?? [],
    [assistantRepoKey, recommendedIssuesByRepo],
  );
  const assistantMessages = useMemo(
    () => assistantConversations[assistantRepoKey] ?? [],
    [assistantConversations, assistantRepoKey],
  );

  useEffect(() => {
    // Abort in-flight request & release model session when active repository changes or unmounts
    return () => {
      assistantAbortRef.current?.abort();
      assistantAbortRef.current = null;
      assistantModelManager.releaseSession();
    };
  }, [assistantRepoKey]);

  useEffect(() => {
    analysisRef.current = analysis;
    comparisonLenRef.current = comparison.length;
  }, [analysis, comparison.length]);

  const historyData = useSyncExternalStore(subscribeToHistory, readHistorySnapshot, () => "[]");
  const history = useMemo(() => parseHistory(historyData), [historyData]);
  const hasSessionToken = useSyncExternalStore(
    subscribeToToken,
    () => Boolean(getSessionGitHubToken()),
    () => false,
  );
  const cursorEnabled = useSyncExternalStore(subscribeToCursor, readCursorSnapshot, () => true);

  const loadRepository = useCallback(
    async (value: string, options?: { refresh?: boolean }): Promise<RepositoryAnalysis | null> => {
      const normalizedKey = value.trim().toLowerCase();
      if (!options?.refresh && inFlightRepoRef.current?.key === normalizedKey) {
        return inFlightRepoRef.current.promise;
      }

      repoAbortRef.current?.abort();
      const controller = new AbortController();
      repoAbortRef.current = controller;

      const reqId = ++activeRequestId.current;
      setLoading(true);
      setError("");

      const task: Promise<RepositoryAnalysis | null> = (async () => {
        try {
          const result = await fetchRepositoryAnalysis(value, {
            signal: controller.signal,
            refresh: options?.refresh,
            onRateLimit: (meta) => setRateLimitInfo(meta),
          });
          if (reqId !== activeRequestId.current || controller.signal.aborted) return null;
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
          if (
            controller.signal.aborted ||
            (reason instanceof Error && reason.name === "AbortError") ||
            reqId !== activeRequestId.current
          ) {
            return null;
          }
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
          if (inFlightRepoRef.current?.key === normalizedKey) {
            inFlightRepoRef.current = null;
          }
          if (reqId === activeRequestId.current) setLoading(false);
        }
      })();

      inFlightRepoRef.current = { key: normalizedKey, promise: task };
      return task;
    },
    [],
  );

  const syncFromLocation = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (!window.location.pathname.startsWith("/dashboard")) return;
    const report = parseReportSearch(window.location.search);
    setPeriod(report.period);

    const alreadyLoaded =
      analysisRef.current?.repository.full_name.toLowerCase() === report.repository.toLowerCase();
    if (!alreadyLoaded) {
      setComparison([]);
      setCompareError("");
      const primary = await loadRepository(report.repository);
      if (!primary) return;
    }

    if (report.comparisons.length > 0 && comparisonLenRef.current === 0) {
      const results = await Promise.all(
        report.comparisons.map(async (repo) => {
          try {
            return await fetchRepositoryAnalysis(repo);
          } catch {
            return null;
          }
        }),
      );
      setComparison(results.filter((item): item is RepositoryAnalysis => item !== null));
    }
  }, [loadRepository]);

  useEffect(() => {
    if (!pathname.startsWith("/dashboard")) return;
    let active = true;
    queueMicrotask(() => {
      if (active) void syncFromLocation();
    });
    return () => {
      active = false;
    };
  }, [pathname, syncFromLocation]);

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname.startsWith("/dashboard")) {
        void syncFromLocation();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [syncFromLocation]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const pushDashboardUrl = useCallback(
    (repository: string, comparisons: string[], selectedPeriod = period) => {
      if (typeof window === "undefined") return;
      const target = buildDashboardUrl(
        window.location.pathname.startsWith("/dashboard") ? window.location.pathname : "/dashboard",
        repository,
        comparisons,
        selectedPeriod,
      );
      window.history.pushState(null, "", target);
    },
    [period],
  );

  const selectRepository = useCallback(
    async (value: string, targetRoute?: string) => {
      const result = await loadRepository(value);
      if (result) {
        setComparison([]);
        if (targetRoute) {
          router.push(buildDashboardUrl(targetRoute, result.repository.full_name, [], period));
        } else {
          pushDashboardUrl(result.repository.full_name, []);
        }
      }
      return result;
    },
    [loadRepository, period, pushDashboardUrl, router],
  );

  const changePeriod = useCallback(
    (weeks: Period) => {
      setPeriod(weeks);
      if (analysis) {
        pushDashboardUrl(
          analysis.repository.full_name,
          comparison.map((item) => item.repository.full_name),
          weeks,
        );
      }
    },
    [analysis, comparison, pushDashboardUrl],
  );

  const copyReportLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyFeedback("Report link copied.");
    } catch {
      setCopyFeedback("Could not copy report link.");
    }
    window.setTimeout(() => setCopyFeedback(""), 3000);
  }, []);

  const allCompared = useMemo(
    () => [...(analysis ? [analysis] : []), ...comparison].slice(0, 3),
    [analysis, comparison],
  );

  const addComparison = useCallback(
    async (overrideInput?: string) => {
      const raw = overrideInput ?? compareInput;
      let clean: string;
      try {
        clean = parseRepositoryInput(raw);
      } catch {
        setCompareError("Use a public repository in owner/repository format.");
        return;
      }
      if (allCompared.some((item) => item.repository.full_name.toLowerCase() === clean.toLowerCase())) {
        return;
      }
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
        pushDashboardUrl(
          analysis?.repository.full_name ?? initialRepo,
          next.map((item) => item.repository.full_name),
        );
        if (!overrideInput) setCompareInput("");
      } catch (reason) {
        setCompareError(reason instanceof Error ? reason.message : "Comparison failed.");
      } finally {
        setCompareLoading(false);
      }
    },
    [allCompared, analysis?.repository.full_name, compareInput, comparison, pushDashboardUrl],
  );

  const removeComparison = useCallback(
    (fullName: string) => {
      const next = comparison.filter(
        (item) => item.repository.full_name.toLowerCase() !== fullName.toLowerCase(),
      );
      setComparison(next);
      setCompareError("");
      pushDashboardUrl(
        analysis?.repository.full_name ?? initialRepo,
        next.map((item) => item.repository.full_name),
      );
    },
    [analysis?.repository.full_name, comparison, pushDashboardUrl],
  );

  const loadBenchmarkPreset = useCallback(
    async (repos: string[]) => {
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
        pushDashboardUrl(
          primary.repository.full_name,
          valid.map((item) => item.repository.full_name),
        );
      } finally {
        setCompareLoading(false);
      }
    },
    [loadRepository, pushDashboardUrl],
  );

  const enterDashboard = useCallback(
    (options?: {
      route?: string;
      repository?: string;
      sourceElement?: HTMLElement | null;
    }) => {
      const route = options?.route ?? "/dashboard";
      let cleanRepo = analysis?.repository.full_name ?? initialRepo;
      if (options?.repository) {
        try {
          cleanRepo = parseRepositoryInput(options.repository);
          setRepoInput(cleanRepo);
        } catch {
          cleanRepo = options.repository.trim() || cleanRepo;
        }
      }

      const targetUrl = buildDashboardUrl(
        route,
        cleanRepo,
        comparison.map((item) => item.repository.full_name),
        period,
      );

      if (reducedMotion) {
        router.push(targetUrl);
        return;
      }

      if (transitionTimer.current) window.clearTimeout(transitionTimer.current);

      const sourceEl = options?.sourceElement;
      if (sourceEl) {
        const rect = sourceEl.getBoundingClientRect();
        const inViewport = rect.top >= 0 && rect.bottom <= window.innerHeight;
        if (inViewport) {
          setGhostRect({
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            value: cleanRepo,
          });
        }
      }

      setTransitionPhase("intent");
      window.setTimeout(() => {
        setTransitionPhase("dissolve");
      }, 90);

      transitionTimer.current = window.setTimeout(() => {
        setTransitionPhase("reveal");
        router.push(targetUrl);
        window.setTimeout(() => {
          const dest = dashboardSearchEl.current;
          if (dest) {
            const destRect = dest.getBoundingClientRect();
            setGhostRect((prev) =>
              prev
                ? {
                    ...prev,
                    top: destRect.top,
                    left: destRect.left,
                    width: destRect.width,
                    height: destRect.height,
                  }
                : null,
            );
          }
        }, 60);

        window.setTimeout(() => {
          setTransitionPhase("idle");
          setGhostRect(null);
        }, 420);
      }, 240);
    },
    [analysis?.repository.full_name, comparison, period, reducedMotion, router],
  );

  const returnToLanding = useCallback(() => {
    if (reducedMotion) {
      router.push("/");
      return;
    }
    if (transitionTimer.current) window.clearTimeout(transitionTimer.current);
    setTransitionPhase("reverse");
    transitionTimer.current = window.setTimeout(() => {
      router.push("/");
      window.setTimeout(() => setTransitionPhase("idle"), 260);
    }, 220);
  }, [reducedMotion, router]);

  const navigateSection = useCallback(
    (section: NavItem) => {
      const target = sectionRoutes[section];
      const currentRepo = analysis?.repository.full_name ?? repoInput ?? initialRepo;
      const url = buildDashboardUrl(
        target,
        currentRepo,
        comparison.map((item) => item.repository.full_name),
        period,
      );
      router.push(url);
    },
    [analysis?.repository.full_name, comparison, period, repoInput, router],
  );

  const registerDashboardSearch = useCallback((el: HTMLElement | null) => {
    dashboardSearchEl.current = el;
  }, []);

  const stopAssistantGeneration = useCallback(() => {
    assistantReqSeqRef.current += 1;
    assistantAbortRef.current?.abort();
    assistantAbortRef.current = null;
    setAssistantConversations((prev) => {
      const list = prev[assistantRepoKey] ?? [];
      if (!list.some((m) => m.streaming)) return prev;
      return {
        ...prev,
        [assistantRepoKey]: list.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
      };
    });
    setAssistantBusy(false);
    setAssistantStatus("");
    setAssistantWaveState("idle");
  }, [assistantRepoKey]);

  const clearAssistantConversation = useCallback(() => {
    stopAssistantGeneration();
    assistantModelManager.releaseSession();
    setAssistantConversations((prev) => ({
      ...prev,
      [assistantRepoKey]: [],
    }));
    setRecommendedIssuesByRepo((prev) => ({
      ...prev,
      [assistantRepoKey]: [],
    }));
  }, [assistantRepoKey, stopAssistantGeneration]);

  const attachIssueToAssistant = useCallback(
    async (issue: IssueDetail | IssueSummary): Promise<IssueDetail | null> => {
      const repoName = analysisRef.current?.repository.full_name;
      if (!repoName) return null;
      const targetKey = repoName.toLowerCase();
      if ("body" in issue) {
        setAttachedIssuesByRepo((prev) => ({ ...prev, [targetKey]: issue }));
        return issue;
      }
      // Optimistically attach summary as detail, then hydrate full body + linked PRs
      const optimistic: IssueDetail = { ...issue, body: issue.bodyPreview, linkedPulls: [] };
      setAttachedIssuesByRepo((prev) => ({
        ...prev,
        [targetKey]: optimistic,
      }));
      try {
        const token = getSessionGitHubToken();
        const res = await fetch(
          `/api/issues/detail?repo=${encodeURIComponent(repoName)}&number=${issue.number}`,
          { headers: token ? { "x-github-token": token } : undefined },
        );
        if (res.ok) {
          const detail = (await res.json()) as IssueDetail;
          setAttachedIssuesByRepo((prev) => ({ ...prev, [targetKey]: detail }));
          return detail;
        }
      } catch {
        // Keep optimistic issue context if detail hydration fails
      }
      return optimistic;
    },
    [],
  );

  const clearAttachedIssue = useCallback(() => {
    setAttachedIssuesByRepo((prev) => ({ ...prev, [assistantRepoKey]: null }));
  }, [assistantRepoKey]);

  const submitAssistantQuestion = useCallback(
    async (rawQuestion?: string, issueOverride?: IssueDetail | null) => {
      const promptText = (rawQuestion ?? assistantDraft).trim();
      if (!promptText || assistantAbortRef.current) return;

      const targetRepoKey = assistantRepoKey;
      const reqSeq = ++assistantReqSeqRef.current;
      const userMsgId = `u-${Date.now()}-${reqSeq}`;
      const assistantMsgId = `a-${Date.now()}-${reqSeq}`;

      if (!rawQuestion) setAssistantDraft("");

      const existingHistory = assistantConversations[targetRepoKey] ?? [];
      setAssistantConversations((prev) => ({
        ...prev,
        [targetRepoKey]: [
          ...(prev[targetRepoKey] ?? []),
          { id: userMsgId, role: "user", text: promptText },
        ],
      }));

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 30_000);
      assistantAbortRef.current = controller;

      let pendingStreamText: string | null = null;
      let streamFlushTimer: number | null = null;

      const upsertAssistantMsg = (
        text: string,
        streaming: boolean,
        error = false,
        verdict?: AssistantMessage["verdict"],
        responseSource?: AssistantMessage["responseSource"],
        truncated = false,
      ) => {
        if (assistantReqSeqRef.current !== reqSeq) return;
        setAssistantConversations((prev) => {
          const list = prev[targetRepoKey] ?? [];
          const exists = list.some((m) => m.id === assistantMsgId);
          return {
            ...prev,
            [targetRepoKey]: exists
              ? list.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, text, streaming, error, verdict, responseSource, truncated }
                    : m,
                )
              : [
                  ...list,
                  {
                    id: assistantMsgId,
                    role: "assistant",
                    text,
                    streaming,
                    error,
                    verdict,
                    responseSource,
                    truncated,
                  },
                ],
          };
        });
      };

      try {
        const comparedSummaries =
          allCompared.length > 1
            ? allCompared.map((item) => {
                const itemHealth = calculateHealth(item);
                const commits12w =
                  item.activity.weekly.length > 0
                    ? item.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0)
                    : null;
                return {
                  repository: item.repository.full_name,
                  healthScore: itemHealth.score,
                  coveragePct: itemHealth.coverage,
                  commits12w,
                  medianResponseHours: item.issues.medianFirstResponseHours,
                  medianMergeHours: item.pulls.medianMergeHours ?? null,
                };
              })
            : undefined;

        const effectiveQuestion = attachedArchitecture
          ? `[Architecture Context: ${attachedArchitecture.label} — ${attachedArchitecture.summary}; files: ${attachedArchitecture.files.slice(0, 6).join(", ")}]\n${promptText}`
          : promptText;

        const result = await runAssistantTurn({
          question: effectiveQuestion,
          analysis,
          health,
          period,
          authScope: hasSessionToken ? "auth" : "public",
          comparedSummaries,
          attachedIssue: issueOverride ?? attachedIssue,
          recommendedIssues,
          recentTurns: normalizeConversationTurns(
            existingHistory.map((m) => ({ role: m.role, text: m.text })),
          ),
          signal: controller.signal,
          onStatus: (status) => {
            if (assistantReqSeqRef.current !== reqSeq) return;
            if (status) {
              setAssistantBusy(true);
              setAssistantWaveState("thinking");
              setAssistantStatus(status);
            } else {
              setAssistantStatus("");
            }
          },
          onStreamChunk: (accumulated) => {
            if (assistantReqSeqRef.current !== reqSeq) return;
            setAssistantBusy(true);
            setAssistantWaveState("responding");
            pendingStreamText = accumulated;
            if (streamFlushTimer === null) {
              streamFlushTimer = window.requestAnimationFrame(() => {
                streamFlushTimer = null;
                if (pendingStreamText !== null) {
                  upsertAssistantMsg(pendingStreamText, true);
                }
              });
            }
          },
        });

        if (streamFlushTimer !== null) {
          window.cancelAnimationFrame(streamFlushTimer);
          streamFlushTimer = null;
        }

        if (!result.aborted && assistantReqSeqRef.current === reqSeq && result.text) {
          if (result.recommendedIssues && result.recommendedIssues.length > 0) {
            setRecommendedIssuesByRepo((prev) => ({
              ...prev,
              [targetRepoKey]: result.recommendedIssues!,
            }));
          }
          upsertAssistantMsg(
            result.text,
            false,
            result.errorKind === "generation_failed" ||
              result.errorKind === "timeout" ||
              result.errorKind === "rate_limited",
            result.verdict,
            result.metrics.originalSource ?? result.metrics.responseSource,
            Boolean(result.truncated),
          );
        }
      } finally {
        window.clearTimeout(timeout);
        if (assistantReqSeqRef.current === reqSeq) {
          assistantAbortRef.current = null;
          setAssistantBusy(false);
          setAssistantStatus("");
          setAssistantWaveState("idle");
        }
      }
    },
    [
      allCompared,
      analysis,
      assistantConversations,
      assistantDraft,
      assistantRepoKey,
      attachedIssue,
      hasSessionToken,
      health,
      period,
      recommendedIssues,
      attachedArchitecture,
    ],
  );

  const clearAttachedArchitecture = useCallback(() => {
    setAttachedArchByRepo((prev) => ({ ...prev, [assistantRepoKey]: null }));
  }, [assistantRepoKey]);

  const openAssistantWithArchitecture = useCallback(
    (ctx: { label: string; summary: string; files: string[] }, initialPrompt?: string) => {
      setAttachedArchByRepo((prev) => ({ ...prev, [assistantRepoKey]: ctx }));
      if (pathname !== "/dashboard/ai") {
        setFloatingAssistantOpen(true);
      }
      if (initialPrompt) {
        setAssistantDraft(initialPrompt);
      }
    },
    [assistantRepoKey, pathname],
  );

  const openAssistantWithIssue = useCallback(
    async (issue: IssueDetail | IssueSummary, initialPrompt?: string) => {
      const resolvedDetail = await attachIssueToAssistant(issue);
      if (pathname !== "/dashboard/ai") {
        setFloatingAssistantOpen(true);
      }
      if (initialPrompt) {
        void submitAssistantQuestion(initialPrompt, resolvedDetail);
      }
    },
    [attachIssueToAssistant, pathname, submitAssistantQuestion],
  );

  const regenerateAssistantLast = useCallback(() => {
    const lastUser = [...assistantMessages].reverse().find((m) => m.role === "user");
    if (lastUser) void submitAssistantQuestion(lastUser.text);
  }, [assistantMessages, submitAssistantQuestion]);

  const value: PulseContextValue = {
    dark,
    toggleTheme: () => setDark((prev) => !prev),
    collapsed,
    toggleCollapsed: () => setCollapsed((prev) => !prev),
    hasSessionToken,
    rateLimitInfo,
    openCommandPalette: () => setCommandPaletteOpen(true),
    openTokenModal: () => setTokenModalOpen(true),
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
    addComparison,
    removeComparison,
    loadBenchmarkPreset,
    copyReportLink,
    transitionPhase,
    enterDashboard,
    returnToLanding,
    registerDashboardSearch,
    navigateSection,
    assistantMessages,
    assistantDraft,
    setAssistantDraft,
    assistantBusy,
    assistantStatus,
    assistantWaveState,
    floatingAssistantOpen,
    setFloatingAssistantOpen,
    attachedIssue,
    attachIssueToAssistant,
    clearAttachedIssue,
    openAssistantWithIssue,
    attachedArchitecture,
    clearAttachedArchitecture,
    openAssistantWithArchitecture,
    recommendedIssues,
    submitAssistantQuestion,
    stopAssistantGeneration,
    regenerateAssistantLast,
    clearAssistantConversation,
  };

  return (
    <PulseContext.Provider value={value}>
      <div
        className={`app-shell ${dark ? "theme-dark" : "theme-light"}${collapsed ? " sidebar-collapsed" : ""}`}
      >
        {!pathname.startsWith("/dashboard") && cursorEnabled && <SignatureCursor />}
        {children}

        <div
          className="pulse-transition-curtain"
          data-phase={transitionPhase}
          aria-hidden="true"
        />

        {ghostRect && (
          <div
            className="pulse-search-ghost pulse-search"
            style={{
              top: ghostRect.top,
              left: ghostRect.left,
              width: ghostRect.width,
              height: ghostRect.height,
            }}
            aria-hidden="true"
          >
            <input readOnly value={ghostRect.value} tabIndex={-1} />
            <span className="pulse-search-submit">Analyze</span>
          </div>
        )}

        {commandPaletteOpen && (
          <CommandPalette
            onClose={() => setCommandPaletteOpen(false)}
            history={history}
            dark={dark}
            canCompareMore={allCompared.length < 3}
            comparedNames={allCompared.map((item) => item.repository.full_name)}
            onAnalyzeRepo={(repo) => {
              if (pathname.startsWith("/dashboard")) {
                void selectRepository(repo);
              } else {
                enterDashboard({ route: "/dashboard", repository: repo });
              }
            }}
            onCompareRepo={(repo) => {
              if (!pathname.startsWith("/dashboard")) {
                enterDashboard({ route: "/dashboard/compare", repository: repo });
              } else {
                void addComparison(repo);
                navigateSection("Compare");
              }
            }}
            onSelectSection={(sec) => {
              if (!pathname.startsWith("/dashboard")) {
                enterDashboard({ route: sectionRoutes[sec] });
              } else {
                navigateSection(sec);
              }
            }}
            onToggleTheme={() => setDark((prev) => !prev)}
            onCopyReportLink={() => void copyReportLink()}
            onChangePeriod={changePeriod}
            onOpenTokenModal={() => setTokenModalOpen(true)}
          />
        )}

        {tokenModalOpen && (
          <TokenModal
            onClose={() => setTokenModalOpen(false)}
            onTokenChange={() => window.dispatchEvent(new Event("pulse-token-change"))}
          />
        )}

        {!pathname.startsWith("/dashboard/ai") && (
          <FloatingAssistant analysis={analysis} health={health} loadingRepo={loading} />
        )}
      </div>
    </PulseContext.Provider>
  );
}
