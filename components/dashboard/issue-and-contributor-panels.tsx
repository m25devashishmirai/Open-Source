"use client";

import { AlertTriangle, ExternalLink, HelpCircle, MessageSquare } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import type { RepositoryAnalysis } from "@/types";
import { NoData } from "./activity-panel";
import { formatDuration, formatNumber } from "./formatters";

function IssueStatusDonut({
  open,
  closed,
  sampled,
}: {
  open: number;
  closed: number;
  sampled: number;
}) {
  const [hovered, setHovered] = useState<"open" | "closed" | null>(null);
  const total = open + closed;
  const radius = 62;
  const circumference = 2 * Math.PI * radius;
  const openRatio = total > 0 ? open / total : 0;
  const openLen = circumference * openRatio;
  const closedLen = circumference * (1 - openRatio);

  const activeCount = hovered === "closed" ? closed : open;
  const activeLabel = hovered === "closed" ? "Closed" : "Open";
  const activePct = total > 0 ? Math.round((activeCount / total) * 100) : 0;

  return (
    <div className="issue-donut-wrap">
      <svg
        viewBox="0 0 164 164"
        className="issue-donut-svg"
        role="img"
        aria-label={`Sampled issue status: ${open} open, ${closed} closed out of ${sampled} sampled`}
      >
        <circle
          cx="82"
          cy="82"
          r={radius}
          fill="none"
          stroke="var(--surface-raised)"
          strokeWidth="14"
        />
        {total > 0 && closed > 0 && (
          <circle
            cx="82"
            cy="82"
            r={radius}
            fill="none"
            stroke="var(--green)"
            strokeWidth={hovered === "closed" ? "16" : "14"}
            strokeDasharray={`${closedLen} ${circumference}`}
            strokeDashoffset={-openLen}
            transform="rotate(-90 82 82)"
            className="issue-donut-seg"
            tabIndex={0}
            aria-label={`Closed issues: ${closed} (${Math.round((closed / total) * 100)}%)`}
            onMouseEnter={() => setHovered("closed")}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered("closed")}
            onBlur={() => setHovered(null)}
          />
        )}
        {total > 0 && open > 0 && (
          <circle
            cx="82"
            cy="82"
            r={radius}
            fill="none"
            stroke="var(--purple)"
            strokeWidth={hovered === "open" ? "16" : "14"}
            strokeDasharray={`${openLen} ${circumference}`}
            strokeDashoffset={0}
            transform="rotate(-90 82 82)"
            className="issue-donut-seg"
            tabIndex={0}
            aria-label={`Open issues: ${open} (${Math.round((open / total) * 100)}%)`}
            onMouseEnter={() => setHovered("open")}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered("open")}
            onBlur={() => setHovered(null)}
          />
        )}
      </svg>
      <div className="issue-donut-center">
        <strong>{total > 0 ? activeCount : "—"}</strong>
        <span>{hovered ? `${activeLabel} (${activePct}%)` : "Open"}</span>
        <small>{total > 0 ? `${closed} closed` : "No sample"}</small>
      </div>
    </div>
  );
}

export function IssueHealthPanel({ analysis }: { analysis: RepositoryAnalysis }) {
  const { issues, pulls } = analysis;
  const incompleteCount = issues.responseOutcomes.incomplete;
  const responseChecked = issues.responseOutcomes.sampled;

  return (
    <section className="panel issue-panel-v2" id="issues">
      <div className="panel-head-clean">
        <h2>Issue health</h2>
        <span className="panel-sub-count">{issues.sampled} sampled issues</span>
      </div>

      <div className="issue-health-grid">
        <div className="issue-donut-col">
          <IssueStatusDonut open={issues.open} closed={issues.closed} sampled={issues.sampled} />
          <div className="issue-donut-legend">
            <span>
              <i style={{ background: "var(--purple)" }} /> {issues.open} open
            </span>
            <span>
              <i style={{ background: "var(--green)" }} /> {issues.closed} closed
            </span>
          </div>
        </div>

        <div className="issue-metrics-col">
          <div className="issue-metric-row">
            <div>
              <span>Median first response</span>
              <small>
                {issues.responses > 0
                  ? `${issues.responses} observed replies · Avg ${formatDuration(issues.averageFirstResponseHours)}`
                  : "No qualifying replies in sample"}
              </small>
            </div>
            <strong>
              {issues.medianFirstResponseHours === null
                ? "—"
                : formatDuration(issues.medianFirstResponseHours)}
            </strong>
          </div>

          <div className="issue-metric-row">
            <div>
              <span>Median time to close</span>
              <small>
                {issues.averageClosingDays !== null
                  ? `Average ${issues.averageClosingDays.toFixed(1)}d`
                  : "No closed issues with timestamps"}
              </small>
            </div>
            <strong>
              {issues.medianClosingDays === null ? "—" : `${issues.medianClosingDays.toFixed(1)}d`}
            </strong>
          </div>

          <div className="issue-metric-row">
            <div>
              <span>Confirmed no reply</span>
              <small>{issues.unanswered} still open without human reply</small>
            </div>
            <strong>{issues.responseOutcomes.confirmedNoReply}</strong>
          </div>
        </div>
      </div>

      {incompleteCount > 0 && (
        <div className="issue-coverage-banner" role="status">
          <AlertTriangle size={15} />
          <span>
            Comment coverage incomplete for {incompleteCount} of {responseChecked} checked issues.
            Incomplete checks are excluded from unanswered counts.
          </span>
        </div>
      )}

      <div className="pr-summary-strip">
        <div className="pr-summary-item">
          <span>Median PR merge time</span>
          <strong>{pulls.medianMergeHours == null ? "—" : formatDuration(pulls.medianMergeHours)}</strong>
        </div>
        <div className="pr-summary-item">
          <span>Merge rate</span>
          <strong>
            {pulls.mergeRatePct == null ? "—" : `${pulls.mergeRatePct}% merged`}
          </strong>
        </div>
        <span className="pr-summary-sample">
          {pulls.merged} merged of {pulls.closed} closed ({pulls.sampled} sampled)
        </span>
      </div>

      <div className="starter-issues-v2">
        <h3>Good first issues &amp; help wanted</h3>
        {issues.starterIssues && issues.starterIssues.length > 0 ? (
          <div className="starter-issue-list">
            {issues.starterIssues.slice(0, 5).map((issue) => (
              <a
                key={issue.number}
                href={issue.html_url}
                target="_blank"
                rel="noreferrer"
                className="starter-issue-row"
              >
                <span className="starter-issue-num">#{issue.number}</span>
                <span className="starter-issue-title" title={issue.title}>
                  {issue.title}
                </span>
                {issue.labels.slice(0, 2).map((label) => (
                  <span
                    key={label}
                    className={`starter-label-badge ${
                      /good first/i.test(label) ? "good-first" : "help-wanted"
                    }`}
                  >
                    {label}
                  </span>
                ))}
                <span className="starter-issue-meta">
                  <MessageSquare size={12} />
                  {issue.comments}
                </span>
                <ExternalLink size={12} />
              </a>
            ))}
          </div>
        ) : (
          <p className="starter-empty">
            No open issues labeled &ldquo;good first issue&rdquo; or &ldquo;help wanted&rdquo; in
            the recent sample.
          </p>
        )}
      </div>

      <details className="issue-methodology-details">
        <summary>How this is calculated</summary>
        <p>
          First response uses the earliest human issue comment, excluding the issue author, bots,
          and pull requests. Up to 10 recent issues are checked individually (one page of 100
          comments each); incomplete comment coverage is excluded from unanswered counts.
        </p>
      </details>
    </section>
  );
}

function ContributorAvatar({ src, login }: { src: string; login: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return (
      <span className="contributor-avatar-fallback" aria-hidden="true">
        {login.slice(0, 2).toUpperCase()}
      </span>
    );
  }
  return (
    <Image
      src={src}
      alt=""
      width={38}
      height={38}
      unoptimized
      className="contributor-avatar-img"
      onError={() => setFailed(true)}
    />
  );
}

export function ContributorsPanel({ analysis }: { analysis: RepositoryAnalysis }) {
  const [expanded, setExpanded] = useState(false);
  const { contributors } = analysis;
  const busFactor50 = contributors.busFactor50 ?? null;
  const topSharePct = contributors.topSharePct ?? null;

  const totalTopSum = contributors.top.reduce((sum, c) => sum + c.contributions, 0);
  const maxContributions = Math.max(contributors.top[0]?.contributions ?? 1, 1);
  const visibleContributors = expanded ? contributors.top.slice(0, 10) : contributors.top.slice(0, 5);

  return (
    <section className="panel contributors-panel-v2" id="contributors">
      <div className="panel-head-clean">
        <h2>Top contributors</h2>
      </div>

      {contributors.top.length ? (
        <>
          <div className="contributors-2col">
            <div className="contributor-leaderboard">
              {visibleContributors.map((person, index) => {
                const barWidth = Math.max(4, (person.contributions / maxContributions) * 100);
                const sharePct =
                  totalTopSum > 0 ? Math.round((person.contributions / totalTopSum) * 100) : null;
                return (
                  <a
                    className="contributor-row-v2"
                    href={person.html_url}
                    key={person.login}
                    target="_blank"
                    rel="noreferrer"
                    title={`${person.login}: ${person.contributions.toLocaleString()} contributions${sharePct !== null ? ` (${sharePct}% of top sample)` : ""}`}
                  >
                    <span className="contributor-rank">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <ContributorAvatar src={person.avatar_url} login={person.login} />
                    <div className="contributor-main">
                      <div className="contributor-meta-line">
                        <span className="contributor-name">{person.login}</span>
                        <span className="contributor-count">
                          {formatNumber(person.contributions)}
                          {sharePct !== null && <small> · {sharePct}%</small>}
                        </span>
                      </div>
                      <div className="contribution-track-v2">
                        <i style={{ width: `${barWidth}%` }} />
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>

            <aside className="contributor-insight-card">
              <div className="contributor-insight-head">
                <span>Contribution insights</span>
                <span
                  title="Bus factor (50%) estimates how many top-100 contributors account for half of sampled commits."
                  aria-label="Bus factor methodology"
                >
                  <HelpCircle size={14} />
                </span>
              </div>

              <p className="contributor-insight-statement">
                {busFactor50 === null ? (
                  "Contributor concentration could not be computed for this sample."
                ) : (
                  <>
                    <strong>{busFactor50}</strong>{" "}
                    {busFactor50 === 1 ? "author accounts" : "authors account"} for{" "}
                    <strong>50%</strong> of sampled contributions.
                  </>
                )}
              </p>

              <div className="contributor-insight-stat">
                <strong>{topSharePct === null ? "—" : `${topSharePct}%`}</strong>
                <span>Top author share of contributions</span>
              </div>

              <small className="contributor-insight-note">
                Derived from GitHub&apos;s top-100 contributors sample, not lifetime commit totals.
              </small>
            </aside>
          </div>

          <div className="contributors-footer">
            <span>Based on {contributors.totalSampled} sampled contributors.</span>
            {contributors.top.length > 5 && (
              <button
                type="button"
                className="contributors-more-btn"
                onClick={() => setExpanded((prev) => !prev)}
              >
                {expanded ? "Show less" : "Show more →"}
              </button>
            )}
          </div>
        </>
      ) : (
        <NoData text="Contributor data is unavailable for this repository." />
      )}
    </section>
  );
}
