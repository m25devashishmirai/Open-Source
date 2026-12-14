"use client";

import { Check, CircleHelp, Clock3, Copy, GitCommitHorizontal, Plus, ShieldCheck, Users } from "lucide-react";
import { useState } from "react";
import { computeAdoptionVerdict } from "@/lib/scoring/verdict";
import type { HealthScore, RepositoryAnalysis } from "@/types";
import { formatDuration, formatNumber } from "./formatters";

function HealthRing({ health }: { health: HealthScore }) {
  const score = health.score;
  return (
    <div className="health-ring" style={{ "--progress": `${score ?? 0}%` } as React.CSSProperties}>
      <div className="health-ring-inner">
        <strong>{score ?? "—"}</strong>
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

  async function copyReadmeBadge() {
    const origin = window.location.origin;
    const badgeUrl = `${origin}/api/badge/${repositoryName}`;
    const reportUrl = `${origin}/?repo=${encodeURIComponent(repositoryName)}`;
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
            <strong>
              {health.score === null
                ? "Not enough data yet"
                : health.score >= 75
                  ? "Looking healthy"
                  : health.score >= 50
                    ? "Room to improve"
                    : "Needs attention"}
            </strong>
            <p>
              Based on {health.metrics.filter((metric) => metric.score !== null).length} of 6 weighted
              signals. Missing data is excluded, not scored as zero.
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

function Kpi({
  icon,
  label,
  value,
  detail,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  accent: string;
}) {
  return (
    <div className="kpi-card">
      <div className={`kpi-icon ${accent}`}>{icon}</div>
      <div className="kpi-label">{label}</div>
      <strong className="kpi-value">{value}</strong>
      <div className="kpi-detail">{detail}</div>
      <span className={`kpi-spark ${accent}`}>
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

export function KpiGrid({ analysis }: { analysis: RepositoryAnalysis }) {
  return (
    <section className="kpi-grid" aria-label="Repository key metrics">
      <Kpi
        icon={<GitCommitHorizontal size={17} />}
        label="Commits · 12 weeks"
        value={formatNumber(analysis.activity.weekly.slice(-12).reduce((sum, item) => sum + item.total, 0))}
        detail={
          analysis.activity.coverage === "complete"
            ? "52 weeks available"
            : `${analysis.activity.weekly.length} weeks available`
        }
        accent="blue"
      />
      <Kpi
        icon={<Clock3 size={17} />}
        label="Median first response"
        value={formatDuration(analysis.issues.medianFirstResponseHours)}
        detail={`${analysis.issues.responses} observed replies`}
        accent="violet"
      />
      <Kpi
        icon={<CircleHelp size={17} />}
        label="Open issues · sample"
        value={formatNumber(analysis.issues.open)}
        detail={`${analysis.issues.sampled} issues sampled`}
        accent="amber"
      />
      <Kpi
        icon={<Users size={17} />}
        label="Contributors sampled"
        value={formatNumber(analysis.contributors.totalSampled)}
        detail="Top contributors returned"
        accent="green"
      />
    </section>
  );
}
