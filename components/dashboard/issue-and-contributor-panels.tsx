"use client";

import { ExternalLink, MessageSquare } from "lucide-react";
import Image from "next/image";
import type { RepositoryAnalysis } from "@/types";
import { NoData } from "./activity-panel";
import { formatDuration, formatNumber } from "./formatters";

export function IssueHealthPanel({ analysis }: { analysis: RepositoryAnalysis }) {
  return (
    <section className="panel issue-panel" id="issues">
      <div className="panel-heading compact">
        <div>
          <div className="eyebrow">COMMUNITY RESPONSE</div>
          <h2>Issue health</h2>
        </div>
        <span className="outline-tag">SAMPLE · {analysis.issues.sampled}</span>
      </div>
      <div className="response-stats">
        <div>
          <span>Median first response</span>
          <strong>{formatDuration(analysis.issues.medianFirstResponseHours)}</strong>
          <small>
            {analysis.issues.responses} observed replies · Average{" "}
            {formatDuration(analysis.issues.averageFirstResponseHours)}
          </small>
        </div>
        <div>
          <span>Median time to close</span>
          <strong>
            {analysis.issues.medianClosingDays === null
              ? "No data"
              : `${analysis.issues.medianClosingDays.toFixed(1)}d`}
          </strong>
          <small>
            Average{" "}
            {analysis.issues.averageClosingDays === null
              ? "—"
              : `${analysis.issues.averageClosingDays.toFixed(1)}d`}
          </small>
        </div>
      </div>
      <div className="issue-distribution">
        <div className="distribution-label">
          <span>Sampled issue status</span>
          <strong>
            {analysis.issues.open} open <i /> {analysis.issues.closed} closed
          </strong>
        </div>
        <div className="distribution-bar">
          <i
            style={{
              width: `${analysis.issues.sampled ? (analysis.issues.open / analysis.issues.sampled) * 100 : 0}%`,
            }}
          />
        </div>
      </div>
      <div className="unanswered-row">
        <span>
          <span className="unanswered-dot" />
          No reply observed in sample
        </span>
        <strong>
          {analysis.issues.responseOutcomes.confirmedNoReply} total · {analysis.issues.unanswered} open
        </strong>
      </div>
      <div className="unanswered-row">
        <span>
          <span className="unanswered-dot incomplete-dot" />
          Incomplete comment coverage
        </span>
        <strong>{analysis.issues.responseOutcomes.incomplete}</strong>
      </div>
      <div className="unanswered-row">
        <span>
          <span className="unanswered-dot pr-dot" />
          Median PR merge time · sample
        </span>
        <strong>
          {formatDuration(analysis.pulls.medianMergeHours ?? null)}
          {analysis.pulls.mergeRatePct !== null && analysis.pulls.mergeRatePct !== undefined
            ? ` · ${analysis.pulls.mergeRatePct}% merged`
            : ""}
        </strong>
      </div>
      {analysis.issues.starterIssues && analysis.issues.starterIssues.length > 0 && (
        <div className="starter-issues">
          <div className="arch-subhead">GOOD FIRST / HELP WANTED ISSUES</div>
          <div className="starter-issue-list">
            {analysis.issues.starterIssues.slice(0, 4).map((issue) => (
              <a
                key={issue.number}
                href={issue.html_url}
                target="_blank"
                rel="noreferrer"
                className="starter-issue-row"
              >
                <span className="starter-issue-num">#{issue.number}</span>
                <span className="starter-issue-title">{issue.title}</span>
                <span className="starter-issue-meta">
                  <MessageSquare size={10} />
                  {issue.comments}
                </span>
                <ExternalLink size={11} />
              </a>
            ))}
          </div>
        </div>
      )}
      <p className="footnote">
        First response uses the earliest human issue comment, excluding the issue author, bots, and pull
        requests. Up to 10 recent issues are checked individually (4 concurrent requests, one page each);
        incomplete comment coverage is excluded from unanswered counts.
      </p>
    </section>
  );
}

export function ContributorsPanel({ analysis }: { analysis: RepositoryAnalysis }) {
  const busFactor50 = analysis.contributors.busFactor50 ?? null;
  const topSharePct = analysis.contributors.topSharePct ?? null;

  return (
    <section className="panel contributors-panel" id="contributors">
      <div className="panel-heading compact">
        <div>
          <div className="eyebrow">PEOPLE POWERING THIS PROJECT</div>
          <h2>Top contributors</h2>
        </div>
        <span className="outline-tag">TOP {analysis.contributors.top.length}</span>
      </div>
      <div className="response-stats">
        <div>
          <span>Bus factor (50%)</span>
          <strong>
            {busFactor50 === null ? "No data" : `${busFactor50} ${busFactor50 === 1 ? "author" : "authors"}`}
          </strong>
          <small>Authors for 50% of top-100 commits</small>
        </div>
        <div>
          <span>Top author share</span>
          <strong>{topSharePct === null ? "No data" : `${topSharePct}%`}</strong>
          <small>Share of sampled contributions</small>
        </div>
      </div>
      {analysis.contributors.top.length ? (
        <div className="contributor-list">
          {analysis.contributors.top.slice(0, 5).map((person, index) => (
            <a
              className="contributor-row"
              href={person.html_url}
              key={person.login}
              target="_blank"
              rel="noreferrer"
            >
              <span className="contributor-rank">{String(index + 1).padStart(2, "0")}</span>
              <Image src={person.avatar_url} alt="" width={23} height={23} unoptimized />
              <span className="contributor-name">{person.login}</span>
              <div className="contribution-track">
                <i
                  style={{
                    width: `${Math.max(
                      4,
                      (person.contributions / Math.max(analysis.contributors.top[0]?.contributions ?? 1, 1)) * 100,
                    )}%`,
                  }}
                />
              </div>
              <strong>{formatNumber(person.contributions)}</strong>
            </a>
          ))}
        </div>
      ) : (
        <NoData text="Contributor data is unavailable for this repository." />
      )}
      <p className="footnote">
        GitHub returns a ranked top-contributors sample (up to 100). Contribution counts are not lifetime
        totals for every contributor.
      </p>
    </section>
  );
}
