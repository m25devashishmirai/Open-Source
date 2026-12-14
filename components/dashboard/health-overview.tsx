"use client";

import { Check, CircleHelp, Clock3, Copy, GitCommitHorizontal, Plus, ShieldCheck, Users } from "lucide-react";
import { useEffect, useState } from "react";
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

function HealthRing({ health }: { health: HealthScore }) {
  const score = health.score;
  const animatedScore = useCountUp(score);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score));
  const offset = circumference * (1 - pct / 100);

  return (
    <div className="health-ring-svg-wrap" role="img" aria-label={`Health score ${score ?? "unavailable"} out of 100`}>
      <svg viewBox="0 0 132 132" className="health-ring-svg">
        <defs>
          <linearGradient id="pulse-health-arc" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--purple)" />
            <stop offset="100%" stopColor="var(--lime)" />
          </linearGradient>
        </defs>
        <circle
          cx="66"
          cy="66"
          r={radius}
          fill="none"
          stroke="var(--surface-raised)"
          strokeWidth="9"
        />
        <circle
          cx="66"
          cy="66"
          r={radius}
          fill="none"
          stroke="url(#pulse-health-arc)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 66 66)"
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
  if (score === null) return <span className="score-pill muted">Not enough data</span>;
  const kind = score >= 70 ? "good" : score >= 40 ? "mid" : "low";
  return <span className={`score-pill ${kind}`}>{score}/100</span>;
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
  const verdict = computeAdoptionVerdict(analysis, health);
  const availableCount = health.metrics.filter((metric) => metric.score !== null).length;

  const statusHeadline =
    health.score === null
      ? "Not enough data yet"
      : health.coverage < 50
        ? "Limited data available"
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
    <section className="health-overview">
      <div className="health-main">
        <div className="section-title-row">
          <div>
            <div className="eyebrow">PROJECT HEALTH</div>
            <h2>Health score</h2>
          </div>
          <div className="health-header-actions">
            <button
              type="button"
              className="copy-report-button"
              onClick={() => void copyReadmeBadge()}
              title="Copy Markdown badge for your README.md"
            >
              {badgeCopied ? <Check size={13} /> : <Copy size={13} />}
              {badgeCopied ? "Badge copied" : "Copy README badge"}
            </button>
            <span className="heuristic-label">
              <ShieldCheck size={14} /> Analytical heuristic
            </span>
          </div>
        </div>
        <div className="health-content">
          <HealthRing health={health} />
          <div className="health-explainer">
            <strong>{statusHeadline}</strong>
            <p>
              {health.coverage < 50
                ? `Score based on ${availableCount} of 6 weighted signals. More repository data is needed for a reliable assessment.`
                : `Based on ${availableCount} of 6 weighted signals. Missing data is excluded, not scored as zero.`}
            </p>
            <div className="confidence" title="Sum of the weights for metrics with available data.">
              <span>Metric coverage</span>
              <div className="confidence-track">
                <i style={{ width: `${health.coverage}%` }} />
              </div>
              <b>{health.coverage}%</b>
            </div>
            <small className="coverage-help">Sum of weights for metrics with available data.</small>
          </div>
        </div>
        <div className={`verdict-strip ${verdict.tier}`}>
          <div className="verdict-copy">
            <span className={`verdict-pill ${verdict.tier}`}>{verdict.label}</span>
            <span>{verdict.summary}</span>
          </div>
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
                  <Plus size={11} />
                  Compare {repo.split("/")[1]}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="score-breakdown">
        <div className="breakdown-header">
          <strong>Score breakdown</strong>
          <span>WEIGHTED METRICS</span>
        </div>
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
    </section>
  );
}

function RealSparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) {
    return <span className="kpi-no-trend">No trend</span>;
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
  const commitSeries = analysis.activity.weekly.slice(-12).map((w) => w.total);
  const issueCreatedSeries = analysis.issues.trend.slice(-8).map((t) => t.created);
  const issueResolvedSeries =
    analysis.issues.responses > 0 ? analysis.issues.trend.slice(-8).map((t) => t.resolved) : [];
  const contributorSeries = analysis.contributors.top.slice(0, 8).map((c) => c.contributions);

  return (
    <section className="kpi-grid" aria-label="Repository key metrics">
      <Kpi
        icon={<GitCommitHorizontal size={17} />}
        label="Commits · 12 weeks"
        value={formatNumber(commitSeries.reduce((sum, item) => sum + item, 0))}
        detail={
          analysis.activity.coverage === "complete"
            ? "52 weeks available"
            : `${analysis.activity.weekly.length} weeks available`
        }
        accent="blue"
        sparkValues={commitSeries}
        sparkColor="#79aaff"
      />
      <Kpi
        icon={<Clock3 size={17} />}
        label="Median first response"
        value={formatDuration(analysis.issues.medianFirstResponseHours)}
        detail={`${analysis.issues.responses} observed replies`}
        accent="violet"
        sparkValues={issueResolvedSeries}
        sparkColor="#927DFF"
      />
      <Kpi
        icon={<CircleHelp size={17} />}
        label="Open issues · sample"
        value={formatNumber(analysis.issues.open)}
        detail={`${analysis.issues.sampled} issues sampled`}
        accent="amber"
        sparkValues={issueCreatedSeries}
        sparkColor="#F5B851"
      />
      <Kpi
        icon={<Users size={17} />}
        label="Contributors sampled"
        value={formatNumber(analysis.contributors.totalSampled)}
        detail="Top contributors returned"
        accent="green"
        sparkValues={contributorSeries}
        sparkColor="#38D399"
      />
    </section>
  );
}
