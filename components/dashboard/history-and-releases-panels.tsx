"use client";

import { BookOpen, Check, GitPullRequest } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { HistoricalResponsivenessPoint, RepositoryAnalysis } from "@/types";
import { NoData } from "./activity-panel";
import { formatDate, formatDuration } from "./formatters";

interface HistoricalResponsivenessPanelProps {
  historyItems: HistoricalResponsivenessPoint[];
  historyPersistent: boolean;
}

export function HistoricalResponsivenessPanel({
  historyItems,
  historyPersistent,
}: HistoricalResponsivenessPanelProps) {
  return (
    <section className="panel history-panel" aria-labelledby="responsiveness-history-title">
      <div className="panel-heading compact">
        <div>
          <div className="eyebrow">LONGITUDINAL VIEW</div>
          <h2 id="responsiveness-history-title">Historical responsiveness</h2>
          <p>Median first-response time in saved analysis snapshots.</p>
        </div>
        <span className="outline-tag">{historyItems.length} SNAPSHOTS</span>
      </div>
      {historyItems.length === 0 ? (
        <NoData
          text={
            historyPersistent
              ? "No historical snapshots yet. Future analyses will be saved when MongoDB is configured."
              : "Historical responsiveness requires an optional MongoDB connection."
          }
        />
      ) : historyItems.length === 1 ? (
        <div className="history-single">
          <strong>{formatDuration(historyItems[0].medianFirstResponseHours)}</strong>
          <span>
            {formatDate(historyItems[0].capturedAt)} ·{" "}
            {historyItems[0].observedReplies === null
              ? "Reply count unavailable"
              : `${historyItems[0].observedReplies} observed replies`}
          </span>
          <small>
            {historyItems[0].methodology === "legacy-repository-comments"
              ? "Previous sampling method: latest repository-wide comments."
              : historyItems[0].methodology === "issue-specific-v1"
                ? "Issue-specific comment sampling."
                : "Sampling method unknown."}
          </small>
        </div>
      ) : (
        <>
          {historyItems.some((point) => point.medianFirstResponseHours !== null) ? (
            <div className="history-chart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={historyItems} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="capturedAt"
                    tickFormatter={(value: string) =>
                      new Date(value).toLocaleDateString("en", { month: "short", day: "numeric" })
                    }
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={30}
                  />
                  <YAxis
                    tickFormatter={(value: number) => formatDuration(value)}
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    content={(props) => {
                      const point = props.payload?.[0]?.payload as HistoricalResponsivenessPoint | undefined;
                      if (!props.active || !point) return null;
                      return (
                        <div className="history-tooltip">
                          <strong>{formatDate(point.capturedAt)}</strong>
                          <span>Median first response: {formatDuration(point.medianFirstResponseHours)}</span>
                          <span>
                            {point.observedReplies === null
                              ? "Reply count unavailable"
                              : `${point.observedReplies} observed replies`}
                          </span>
                          <small>
                            {point.methodology === "legacy-repository-comments"
                              ? "Previous sampling method"
                              : point.methodology === "issue-specific-v1"
                                ? "Issue-specific sampling"
                                : "Sampling method unknown"}
                          </small>
                        </div>
                      );
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="medianFirstResponseHours"
                    name="Median first response (hours)"
                    stroke="#8c7bff"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <NoData text="Saved snapshots do not contain usable response-time observations." />
          )}
          {historyItems.some((point) => point.methodology === "legacy-repository-comments") && (
            <p className="footnote">
              Older snapshots use the previous repository-wide comment sample. The methodology changed, so
              values across this boundary are not directly comparable.
            </p>
          )}
          {historyItems.some((point) => point.methodology === "issue-specific-v1") && (
            <p className="footnote">
              New sampling checks up to 10 issues individually. Reply counts are shown in each chart point’s
              tooltip.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function ReleasesPanel({ analysis }: { analysis: RepositoryAnalysis }) {
  const stableReleaseDates = analysis.releases.items
    .filter((release) => !release.draft && !release.prerelease && release.published_at)
    .map((release) => new Date(release.published_at as string).getTime())
    .sort((a, b) => a - b);

  const averageReleaseGap =
    stableReleaseDates.length > 1
      ? (stableReleaseDates[stableReleaseDates.length - 1] - stableReleaseDates[0]) /
        (stableReleaseDates.length - 1) /
        86_400_000
      : null;

  return (
    <section className="panel releases-panel" id="releases">
      <div className="panel-heading compact">
        <div>
          <div className="eyebrow">SHIPPING & STABILITY</div>
          <h2>Release history</h2>
        </div>
        <a
          className="text-link"
          href={`${analysis.repository.html_url}/releases`}
          target="_blank"
          rel="noreferrer"
        >
          View all releases ↗
        </a>
      </div>
      {analysis.releases.items.length ? (
        <div className="release-list">
          {analysis.releases.items.slice(0, 4).map((release, index) => (
            <a
              href={release.html_url}
              target="_blank"
              rel="noreferrer"
              className="release-row"
              key={release.id}
            >
              <div className={`release-icon ${release.prerelease ? "pre" : ""}`}>
                {release.draft ? <BookOpen size={16} /> : <Check size={16} />}
              </div>
              <div className="release-details">
                <strong>{release.name || release.tag_name}</strong>
                <span>
                  {release.tag_name}
                  {release.prerelease
                    ? " · Prerelease"
                    : release.draft
                      ? " · Draft"
                      : " · Stable release"}
                </span>
              </div>
              <span className="release-date">{formatDate(release.published_at)}</span>
              {index === 0 && !release.draft && <span className="latest-tag">LATEST</span>}
            </a>
          ))}
        </div>
      ) : (
        <NoData
          text={
            analysis.releases.coverage === "unavailable"
              ? "Release data is unavailable from GitHub right now."
              : "No releases have been published."
          }
        />
      )}
      <div className="release-summary">
        <span>
          <span className="release-summary-icon">
            <GitPullRequest size={14} />
          </span>
          {analysis.releases.coverage === "unavailable"
            ? "Release frequency unavailable"
            : `${analysis.releases.monthly.reduce((total, item) => total + item.count, 0)} releases in latest 12 months · ${analysis.releases.totalSampled} sampled`}
        </span>
        <span>
          Avg. stable cadence:{" "}
          <strong>{averageReleaseGap === null ? "—" : `${averageReleaseGap.toFixed(0)} days`}</strong> · latest{" "}
          {formatDate(analysis.releases.latest?.published_at ?? null)}
        </span>
      </div>
    </section>
  );
}
