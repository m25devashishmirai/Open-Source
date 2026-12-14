"use client";

import { ChevronDown, Copy, Plus, Search, X } from "lucide-react";
import Image from "next/image";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { calculateHealth } from "@/lib/scoring/health";
import { benchmarkPresets } from "@/lib/scoring/verdict";
import type { RepositoryAnalysis } from "@/types";
import { formatDuration, formatNumber } from "./formatters";

type CompareView = "table" | "charts";
type CompareMetricKey =
  | "health"
  | "coverage"
  | "stars"
  | "forks"
  | "commits"
  | "prMerge"
  | "releases";

const metricOptions: { key: CompareMetricKey; label: string }[] = [
  { key: "health", label: "Health score" },
  { key: "coverage", label: "Metric coverage (%)" },
  { key: "stars", label: "Stars" },
  { key: "forks", label: "Forks" },
  { key: "commits", label: "Commit activity (12w)" },
  { key: "prMerge", label: "PR merge time (hours)" },
  { key: "releases", label: "Release frequency (12m)" },
];

const repoColors = ["var(--purple)", "var(--green)", "var(--amber)"];

interface ComparePanelProps {
  allCompared: RepositoryAnalysis[];
  compareInput: string;
  onChangeCompareInput: (value: string) => void;
  compareLoading: boolean;
  compareError: string;
  copyFeedback: string;
  onAddComparison: () => void;
  onRemoveComparison?: (fullName: string) => void;
  onLoadPreset: (repos: string[]) => void;
  onCopyReportLink: () => void;
}

export function ComparePanel({
  allCompared,
  compareInput,
  onChangeCompareInput,
  compareLoading,
  compareError,
  copyFeedback,
  onAddComparison,
  onRemoveComparison,
  onLoadPreset,
  onCopyReportLink,
}: ComparePanelProps) {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [view, setView] = useState<CompareView>("table");
  const [chartMetric, setChartMetric] = useState<CompareMetricKey>("health");
  const [addingThird, setAddingThird] = useState(false);

  const scoredRepos = useMemo(
    () =>
      allCompared.map((repo) => ({
        repo,
        health: calculateHealth(repo),
        commits12w:
          repo.activity.weekly.length > 0
            ? repo.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0)
            : null,
        releases12m:
          repo.releases.coverage === "unavailable"
            ? null
            : repo.releases.monthly.reduce((sum, m) => sum + m.count, 0),
      })),
    [allCompared],
  );

  // Best indices for meaningful comparable metrics (never compare missing values as zero)
  const bestResponseIndex = useMemo(() => {
    let bestIdx = -1;
    let bestVal = Infinity;
    scoredRepos.forEach(({ repo }, idx) => {
      const h = repo.issues.medianFirstResponseHours;
      if (h !== null && h < bestVal) {
        bestVal = h;
        bestIdx = idx;
      }
    });
    return scoredRepos.filter((r) => r.repo.issues.medianFirstResponseHours !== null).length >= 2
      ? bestIdx
      : -1;
  }, [scoredRepos]);

  const bestMergeIndex = useMemo(() => {
    let bestIdx = -1;
    let bestVal = Infinity;
    scoredRepos.forEach(({ repo }, idx) => {
      const h = repo.pulls.medianMergeHours;
      if (h !== null && h !== undefined && h < bestVal) {
        bestVal = h;
        bestIdx = idx;
      }
    });
    return scoredRepos.filter((r) => r.repo.pulls.medianMergeHours != null).length >= 2
      ? bestIdx
      : -1;
  }, [scoredRepos]);

  const chartSeries = useMemo(() => {
    return scoredRepos.map(({ repo, health, commits12w, releases12m }, idx) => {
      let value: number | null = null;
      let display = "—";
      if (chartMetric === "health") {
        value = health.score;
        display = health.score === null ? "—" : `${health.score}/100`;
      } else if (chartMetric === "coverage") {
        value = health.coverage;
        display = `${health.coverage}%`;
      } else if (chartMetric === "stars") {
        value = repo.repository.stargazers_count;
        display = formatNumber(value);
      } else if (chartMetric === "forks") {
        value = repo.repository.forks_count;
        display = formatNumber(value);
      } else if (chartMetric === "commits") {
        value = commits12w;
        display = commits12w === null ? "—" : formatNumber(commits12w);
      } else if (chartMetric === "prMerge") {
        value = repo.pulls.medianMergeHours == null ? null : Math.round(repo.pulls.medianMergeHours);
        display = formatDuration(repo.pulls.medianMergeHours ?? null);
      } else {
        value = releases12m;
        display = releases12m === null ? "—" : String(releases12m);
      }
      return {
        repository: repo.repository.full_name,
        value,
        display,
        color: repoColors[idx % repoColors.length],
      };
    });
  }, [chartMetric, scoredRepos]);

  const plottedChartSeries = useMemo(
    () => chartSeries.filter((item) => item.value !== null),
    [chartSeries],
  );
  const unavailableChartRepos = useMemo(
    () => chartSeries.filter((item) => item.value === null).map((item) => item.repository),
    [chartSeries],
  );

  const hasMultiple = allCompared.length >= 2;

  return (
    <section className="panel compare-panel-v2" id="compare">
      <div className="panel-head-clean">
        <div>
          <h2>Compare repositories</h2>
          <p>Compare health, activity and contribution metrics across up to three repositories.</p>
        </div>

        <div className="compare-header-actions">
          <div className="benchmarks-dropdown-wrap">
            <button
              type="button"
              className="copy-report-button"
              aria-expanded={presetsOpen}
              onClick={() => setPresetsOpen((prev) => !prev)}
            >
              Benchmarks
              <ChevronDown size={14} />
            </button>
            {presetsOpen && (
              <div className="benchmarks-menu" role="menu">
                {benchmarkPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    role="menuitem"
                    disabled={compareLoading}
                    onClick={() => {
                      setPresetsOpen(false);
                      onLoadPreset(preset.repos);
                    }}
                  >
                    <strong>{preset.label}</strong>
                    <small>{preset.repos.join(" · ")}</small>
                  </button>
                ))}
              </div>
            )}
          </div>

          {hasMultiple && (
            <div className="period-segmented" role="group" aria-label="Comparison view">
              <button
                type="button"
                className={view === "table" ? "selected" : ""}
                onClick={() => setView("table")}
              >
                Table
              </button>
              <button
                type="button"
                className={view === "charts" ? "selected" : ""}
                onClick={() => setView("charts")}
              >
                Charts
              </button>
            </div>
          )}

          <button className="copy-report-button" type="button" onClick={onCopyReportLink}>
            <Copy size={14} />
            Copy link
          </button>
          <span className="sr-only" aria-live="polite">
            {copyFeedback}
          </span>
        </div>
      </div>

      {copyFeedback && (
        <p className="copy-feedback" role="status">
          {copyFeedback}
        </p>
      )}
      {compareError && <p className="inline-error">{compareError}</p>}

      {!hasMultiple ? (
        /* STATE A: One repository selected */
        <div className="compare-single-grid">
          {scoredRepos[0] && (
            <div className="compare-selected-card">
              <div className="compare-selected-top">
                <Image
                  src={scoredRepos[0].repo.repository.owner.avatar_url}
                  alt=""
                  width={40}
                  height={40}
                  unoptimized
                />
                <div>
                  <strong>{scoredRepos[0].repo.repository.full_name}</strong>
                  <span>Current repository</span>
                </div>
              </div>
              <div className="compare-selected-badges">
                <span className="compare-metric-badge">
                  Health{" "}
                  <strong>
                    {scoredRepos[0].health.score === null
                      ? "—"
                      : `${scoredRepos[0].health.score}/100`}
                  </strong>
                </span>
                <span className="compare-metric-badge muted">
                  {scoredRepos[0].health.coverage}% coverage
                </span>
              </div>
            </div>
          )}

          <form
            className="compare-add-card"
            onSubmit={(event) => {
              event.preventDefault();
              onAddComparison();
            }}
          >
            <div className="compare-add-input-row">
              <Search size={16} />
              <input
                value={compareInput}
                onChange={(event) => onChangeCompareInput(event.target.value)}
                placeholder="Search for a repository..."
                aria-label="Repository to compare"
              />
            </div>
            <button type="submit" disabled={compareLoading} className="compare-add-btn">
              {compareLoading ? (
                <span className="spinner" />
              ) : (
                <>
                  <Plus size={15} /> Add repository
                </>
              )}
            </button>
          </form>
        </div>
      ) : view === "table" ? (
        /* STATE B: Transposed Comparison Matrix (2 or 3 repositories) */
        <div className="compare-matrix-wrap">
          {addingThird && allCompared.length < 3 && (
            <form
              className="compare-inline-add"
              onSubmit={(event) => {
                event.preventDefault();
                onAddComparison();
                setAddingThird(false);
              }}
            >
              <Search size={15} />
              <input
                value={compareInput}
                onChange={(event) => onChangeCompareInput(event.target.value)}
                placeholder="Add 3rd repository (owner/name)..."
                aria-label="Repository to compare"
                autoFocus
              />
              <button type="submit" disabled={compareLoading}>
                {compareLoading ? <span className="spinner" /> : "Add"}
              </button>
              <button type="button" onClick={() => setAddingThird(false)} aria-label="Cancel">
                <X size={14} />
              </button>
            </form>
          )}

          <table className="compare-matrix">
            <thead>
              <tr>
                <th scope="col" className="sticky-col">
                  Metric
                </th>
                {scoredRepos.map(({ repo }, idx) => (
                  <th key={repo.repository.id} scope="col">
                    <div className="compare-col-head">
                      <Image
                        src={repo.repository.owner.avatar_url}
                        alt=""
                        width={24}
                        height={24}
                        unoptimized
                      />
                      <span>{repo.repository.full_name}</span>
                      {idx > 0 && onRemoveComparison && (
                        <button
                          type="button"
                          className="compare-remove-btn"
                          onClick={() => onRemoveComparison(repo.repository.full_name)}
                          aria-label={`Remove ${repo.repository.full_name}`}
                          title="Remove repository"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  </th>
                ))}
                {allCompared.length === 2 && !addingThird && (
                  <th scope="col" className="compare-add-col-head">
                    <button
                      type="button"
                      className="compare-add-third-btn"
                      onClick={() => setAddingThird(true)}
                    >
                      <Plus size={13} /> Add
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" className="sticky-col">
                  Health score
                </th>
                {scoredRepos.map(({ repo, health }) => (
                  <td key={repo.repository.id}>
                    <div className="matrix-bar-cell">
                      <strong>{health.score === null ? "—" : `${health.score}/100`}</strong>
                      <div className="matrix-mini-track">
                        <i style={{ width: `${health.score ?? 0}%` }} />
                      </div>
                    </div>
                  </td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Metric coverage
                </th>
                {scoredRepos.map(({ repo, health }) => (
                  <td key={repo.repository.id}>
                    <div className="matrix-bar-cell">
                      <span>{health.coverage}%</span>
                      <div className="matrix-mini-track">
                        <i style={{ width: `${health.coverage}%`, background: "var(--green)" }} />
                      </div>
                    </div>
                  </td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Stars
                </th>
                {scoredRepos.map(({ repo }) => (
                  <td key={repo.repository.id}>{formatNumber(repo.repository.stargazers_count)}</td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Forks
                </th>
                {scoredRepos.map(({ repo }) => (
                  <td key={repo.repository.id}>{formatNumber(repo.repository.forks_count)}</td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Commits (12w)
                </th>
                {scoredRepos.map(({ repo, commits12w }) => (
                  <td key={repo.repository.id}>
                    {commits12w === null ? "—" : formatNumber(commits12w)}
                  </td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Median response
                </th>
                {scoredRepos.map(({ repo }, idx) => (
                  <td
                    key={repo.repository.id}
                    className={idx === bestResponseIndex ? "matrix-cell-highlight" : undefined}
                  >
                    {repo.issues.medianFirstResponseHours === null
                      ? "—"
                      : formatDuration(repo.issues.medianFirstResponseHours)}
                  </td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  PR merge time
                </th>
                {scoredRepos.map(({ repo }, idx) => (
                  <td
                    key={repo.repository.id}
                    className={idx === bestMergeIndex ? "matrix-cell-highlight" : undefined}
                  >
                    {repo.pulls.medianMergeHours == null
                      ? "—"
                      : formatDuration(repo.pulls.medianMergeHours)}
                  </td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Bus factor (50%)
                </th>
                {scoredRepos.map(({ repo }) => (
                  <td key={repo.repository.id}>{repo.contributors.busFactor50 ?? "—"}</td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Contributors
                </th>
                {scoredRepos.map(({ repo }) => (
                  <td key={repo.repository.id}>
                    {repo.contributors.coverage === "unavailable"
                      ? "—"
                      : repo.contributors.totalSampled}
                  </td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>

              <tr>
                <th scope="row" className="sticky-col">
                  Releases (12m)
                </th>
                {scoredRepos.map(({ repo, releases12m }) => (
                  <td key={repo.repository.id}>{releases12m === null ? "—" : releases12m}</td>
                ))}
                {allCompared.length === 2 && !addingThird && <td />}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        /* STATE C: Optional Single-Metric Horizontal Comparison Chart */
        <div className="compare-chart-v2">
          <div className="compare-chart-toolbar">
            <label htmlFor="compare-metric-select">Metric</label>
            <select
              id="compare-metric-select"
              value={chartMetric}
              onChange={(event) => setChartMetric(event.target.value as CompareMetricKey)}
            >
              {metricOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          {plottedChartSeries.length === 0 ? (
            <p className="compare-chart-unavailable">
              Not enough comparable data to plot this metric for the selected repositories.
            </p>
          ) : (
            <div className="compare-chart-area-v2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={plottedChartSeries}
                  margin={{ top: 8, right: 56, left: 20, bottom: 8 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" horizontal={false} />
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="repository"
                    width={150}
                    tick={{ fill: "var(--text)", fontSize: 13 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={false}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const item = payload[0].payload as { repository: string; display: string };
                      return (
                        <div className="chart-compact-tooltip">
                          <strong>{item.repository}</strong> · {item.display}
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="value" radius={[0, 8, 8, 0]} maxBarSize={30}>
                    {plottedChartSeries.map((entry) => (
                      <Cell key={entry.repository} fill={entry.color} />
                    ))}
                    <LabelList
                      dataKey="display"
                      position="right"
                      style={{ fill: "var(--subtle)", fontSize: 13, fontWeight: 600 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          {plottedChartSeries.length > 0 && unavailableChartRepos.length > 0 && (
            <p className="compare-chart-unavailable">
              Data unavailable for {unavailableChartRepos.join(", ")} — omitted from chart.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
