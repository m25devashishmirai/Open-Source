"use client";

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Copy,
  GitCommitHorizontal,
  Plus,
  ShieldAlert,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { generateDiagnostics, type DiagnosticSeverity } from "@/lib/scoring/diagnostics";
import { computeAdoptionVerdict } from "@/lib/scoring/verdict";
import type { HealthScore, RepositoryAnalysis } from "@/types";
import { formatDuration, formatNumber } from "./formatters";
import { useReducedMotion } from "./use-reduced-motion";

function useCountUp(target: number | null): number | null {
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = useState<number | null>(target);

  useEffect(() => {
    if (target === null || reducedMotion) return;
    let frame = 0;
    const duration = 560;
    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(target * eased));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, reducedMotion]);

  if (target === null || reducedMotion) return target;
  return display;
}

function HealthRing({ health, provisional }: { health: HealthScore; provisional: boolean }) {
  const score = health.score;
  const animatedScore = useCountUp(score);
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  const offset = circumference * (1 - pct / 100);

  return (
    <div
      className={`health-ring-svg-wrap ${provisional ? "provisional" : ""}`}
      role="img"
      aria-label={`Health score ${score ?? "unavailable"} out of 100`}
    >
      <svg viewBox="0 0 136 136" className="health-ring-svg">
        <defs>
          <linearGradient id="pulse-health-arc" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--purple)" />
            <stop offset="100%" stopColor="var(--lime)" />
          </linearGradient>
        </defs>
        <circle
          cx="68"
          cy="68"
          r={radius}
          fill="none"
          stroke="var(--surface-raised)"
          strokeWidth="8"
        />
        <circle
          cx="68"
          cy="68"
          r={radius}
          fill="none"
          stroke={provisional ? "var(--muted)" : "url(#pulse-health-arc)"}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 68 68)"
          className="health-ring-arc"
        />
      </svg>
      <div className="health-ring-inner">
        <strong>{animatedScore ?? "—"}</strong>
        <span>out of 100</span>
      </div>
    </div>
  );
}

export function ScoreLabel({ score }: { score: number | null }) {
  if (score === null) {
    return (
      <span className="score-dash" title="Not enough data">
        —
      </span>
    );
  }
  const kind = score >= 70 ? "good" : score >= 40 ? "mid" : "low";
  return <span className={`score-pill ${kind}`}>{score}</span>;
}

function InsightIcon({ severity }: { severity: DiagnosticSeverity }) {
  if (severity === "positive") return <CheckCircle2 size={14} />;
  if (severity === "critical") return <ShieldAlert size={14} />;
  return <AlertTriangle size={14} />;
}

export function HealthOverview({
  analysis,
  health,
  repositoryName,
  onCompareSuggested,
}: {
  analysis: RepositoryAnalysis;
  health: HealthScore;
  repositoryName: string;
  onCompareSuggested: (repo: string) => void;
}) {
  const [badgeCopied, setBadgeCopied] = useState(false);
  const verdict = useMemo(() => computeAdoptionVerdict(analysis, health), [analysis, health]);
  const diagnostics = useMemo(() => generateDiagnostics(analysis, health), [analysis, health]);
  const availableCount = health.metrics.filter((metric) => metric.score !== null).length;
  const provisional = health.score === null || health.coverage < 50;

  const statusHeadline =
    health.score === null
      ? "Insufficient data"
      : provisional
        ? "Provisional score"
        : health.score >= 75
          ? "Looking healthy"
          : health.score >= 50
            ? "Room to improve"
            : "Needs attention";

  async function copyReadmeBadge() {
    const origin = window.location.origin;
    const badgeUrl = `${origin}/api/badge/${repositoryName}`;
    const reportUrl = `${origin}/dashboard?repo=${encodeURIComponent(repositoryName)}`;
    const markdown = `[![Pulse Health](${badgeUrl})](${reportUrl})`;
    try {
      await navigator.clipboard.writeText(markdown);
      setBadgeCopied(true);
      window.setTimeout(() => setBadgeCopied(false), 2500);
    } catch {
      setBadgeCopied(false);
    }
  }

  return (
    <section className="health-overview-3col" aria-label="Health score overview">
      {/* Column 1: Health Score */}
      <div className="health-col health-col-score">
        <div className="health-col-head">
          <h2>Health score</h2>
          <button
            type="button"
            className="copy-report-button"
            onClick={() => void copyReadmeBadge()}
            title="Copy Markdown badge for README.md"
          >
            {badgeCopied ? <Check size={13} /> : <Copy size={13} />}
            {badgeCopied ? "Copied" : "Badge"}
          </button>
        </div>

        <div className="health-score-center">
          <HealthRing health={health} provisional={provisional} />
          <div className="health-score-meta">
            <strong>{statusHeadline}</strong>
            <span>
              {availableCount} of 6 signals · {health.coverage}% coverage
            </span>
          </div>
          <div className="confidence-track" title="Sum of weights for metrics with available data">
            <i style={{ width: `${health.coverage}%` }} />
          </div>
        </div>
      </div>

      {/* Column 2: Score Breakdown */}
      <div className="health-col health-col-breakdown">
        <div className="health-col-head">
          <h2>Score breakdown</h2>
          <span className="health-col-sub">Weighted heuristic</span>
        </div>

        <div className="breakdown-rows">
          {health.metrics.map((metric) => (
            <div className="metric-row" key={metric.key} title={metric.explanation}>
              <span
                className={`metric-dot ${
                  metric.score === null
                    ? "unknown"
                    : metric.score >= 70
                      ? "green"
                      : metric.score >= 40
                        ? "amber"
                        : "red"
                }`}
              />
              <span className="metric-label">{metric.label}</span>
              <div className="metric-bar">
                <i
                  style={{ width: `${metric.score ?? 0}%` }}
                  className={metric.score !== null && metric.score >= 70 ? "green" : ""}
                />
              </div>
              <ScoreLabel score={metric.score} />
            </div>
          ))}
        </div>
      </div>

      {/* Column 3: Repository Insights */}
      <div className="health-col health-col-insights">
        <div className="health-col-head">
          <h2>Repository insights</h2>
        </div>

        <div className="insights-badge-row">
          <span className={`verdict-pill ${verdict.tier}`}>{verdict.label}</span>
        </div>

        <p className="insights-summary">{verdict.summary}</p>

        {!provisional && diagnostics.length > 0 && (
          <ul className="insights-list">
            {diagnostics.slice(0, 3).map((item) => (
              <li key={item.id} className={item.severity}>
                <InsightIcon severity={item.severity} />
                <span>{item.title}</span>
              </li>
            ))}
          </ul>
        )}

        {verdict.suggestions.length > 0 && (
          <div className="verdict-actions">
            {verdict.suggestions.map((repo) => (
              <button
                key={repo}
                type="button"
                className="verdict-compare-btn"
                onClick={() => onCompareSuggested(repo)}
                title={`Compare ${repositoryName} with ${repo}`}
              >
                <Plus size={12} />
                Compare {repo.split("/")[1]}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function RealSparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) {
    return null;
  }
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = Math.max(max - min, 1);
  const w = 68;
  const h = 24;
  const points = values
    .map((v, idx) => {
      const x = (idx / Math.max(values.length - 1, 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="kpi-real-spark" aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function Kpi({
  icon,
  label,
  value,
  detail,
  accent,
  sparkValues,
  sparkColor,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  accent: string;
  sparkValues: number[];
  sparkColor: string;
}) {
  return (
    <div className="kpi-card">
      <div className={`kpi-icon ${accent}`}>{icon}</div>
      <div className="kpi-label">{label}</div>
      <strong className="kpi-value">{value}</strong>
      <div className="kpi-detail">{detail}</div>
      <div className="kpi-spark-wrap">
        <RealSparkline values={sparkValues} color={sparkColor} />
      </div>
    </div>
  );
}

export function KpiGrid({ analysis }: { analysis: RepositoryAnalysis }) {
  const hasCommits = analysis.activity.weekly.length > 0;
  const commitSeries = analysis.activity.weekly.slice(-12).map((w) => w.total);

  const hasIssues = analysis.issues.coverage !== "unavailable";
  const issueCreatedSeries = hasIssues ? analysis.issues.trend.slice(-8).map((t) => t.created) : [];
  const issueResolvedSeries =
    hasIssues && analysis.issues.responses > 0
      ? analysis.issues.trend.slice(-8).map((t) => t.resolved)
      : [];

  const hasContributors = analysis.contributors.coverage !== "unavailable";
  const contributorSeries = hasContributors
    ? analysis.contributors.top.slice(0, 8).map((c) => c.contributions)
    : [];

  return (
    <section className="kpi-grid" aria-label="Repository key metrics">
      <Kpi
        icon={<GitCommitHorizontal size={18} />}
        label="Commits (12 weeks)"
        value={hasCommits ? formatNumber(commitSeries.reduce((sum, item) => sum + item, 0)) : "—"}
        detail={
          !hasCommits
            ? "Commit statistics unavailable"
            : analysis.activity.coverage === "complete"
              ? "52 weeks available"
              : `${analysis.activity.weekly.length} weeks available`
        }
        accent="blue"
        sparkValues={commitSeries}
        sparkColor="#79aaff"
      />
      <Kpi
        icon={<Clock3 size={18} />}
        label="Median first response"
        value={formatDuration(analysis.issues.medianFirstResponseHours)}
        detail={
          !hasIssues
            ? "Issue sample unavailable"
            : `${analysis.issues.responses} observed replies`
        }
        accent="violet"
        sparkValues={issueResolvedSeries}
        sparkColor="#927DFF"
      />
      <Kpi
        icon={<CircleHelp size={18} />}
        label="Open issues (sample)"
        value={hasIssues ? formatNumber(analysis.issues.open) : "—"}
        detail={hasIssues ? `${analysis.issues.sampled} issues sampled` : "Issue sample unavailable"}
        accent="amber"
        sparkValues={issueCreatedSeries}
        sparkColor="#F5B851"
      />
      <Kpi
        icon={<Users size={18} />}
        label="Contributors sampled"
        value={hasContributors ? formatNumber(analysis.contributors.totalSampled) : "—"}
        detail={hasContributors ? "Top contributors returned" : "Contributor data unavailable"}
        accent="green"
        sparkValues={contributorSeries}
        sparkColor="#38D399"
      />
    </section>
  );
}
