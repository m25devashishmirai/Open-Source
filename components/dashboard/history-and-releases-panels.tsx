"use client";

import { Check, ChevronRight, Copy, ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";
import { AssistantMarkdown } from "@/components/assistant/assistant-markdown";
import type { Release, RepositoryAnalysis } from "@/types";
import { NoData } from "./activity-panel";

function formatLongDate(value: string | null): string {
  if (!value) return "Undated";
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return "Undated";
  return parsed.toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" });
}

export function ReleasesPanel({ analysis }: { analysis: RepositoryAnalysis }) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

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

  const releases12m =
    analysis.releases.coverage === "unavailable"
      ? null
      : analysis.releases.monthly.reduce((total, item) => total + item.count, 0);

  const latestId = analysis.releases.latest?.id ?? null;

  const groupedByDate = useMemo(() => {
    const groups: { dateLabel: string; items: Release[] }[] = [];
    const byKey = new Map<string, Release[]>();
    const sorted = [...analysis.releases.items].slice(0, 8).sort((a, b) => {
      const ta = a.published_at ? new Date(a.published_at).getTime() : 0;
      const tb = b.published_at ? new Date(b.published_at).getTime() : 0;
      return tb - ta;
    });

    for (const rel of sorted) {
      const key = formatLongDate(rel.published_at);
      const list = byKey.get(key) ?? [];
      list.push(rel);
      byKey.set(key, list);
    }

    for (const [dateLabel, items] of byKey.entries()) {
      groups.push({ dateLabel, items });
    }
    return groups;
  }, [analysis.releases.items]);

  return (
    <section className="panel releases-panel-v2" id="releases">
      <div className="panel-head-clean">
        <h2>Release history</h2>
        <a
          className="text-link"
          href={`${analysis.repository.html_url}/releases`}
          target="_blank"
          rel="noreferrer"
        >
          View all releases →
        </a>
      </div>

      <div className="release-summary-grid">
        <div className="release-summary-box">
          <strong>{releases12m === null ? "—" : releases12m}</strong>
          <span>Releases in 12 months</span>
        </div>
        <div className="release-summary-box">
          <strong>
            {averageReleaseGap === null ? "—" : `${Math.max(1, Math.round(averageReleaseGap))} days`}
          </strong>
          <span>Average stable release interval</span>
        </div>
      </div>

      {groupedByDate.length > 0 ? (
        <div className="release-timeline">
          {groupedByDate.map((group) => {
            const hasLatest = group.items.some((rel) => rel.id === latestId);
            return (
              <div className="release-date-group" key={group.dateLabel}>
                <span
                  className={`release-timeline-node ${hasLatest ? "latest" : ""}`}
                  aria-hidden="true"
                />
                <div className="release-date-heading">{group.dateLabel}</div>
                <div className="release-group-items">
                  {group.items.map((release) => {
                    const isLatest = release.id === latestId;
                    const hasNotes = Boolean(release.body?.trim());
                    const isExpanded = expandedId === release.id;

                    return (
                      <div key={release.id} className="release-entry">
                        <div className="release-entry-row">
                          <div className="release-entry-title">
                            <a href={release.html_url} target="_blank" rel="noreferrer">
                              {release.name || release.tag_name}
                            </a>
                            <span className="release-tag-mono">{release.tag_name}</span>
                            {release.prerelease && (
                              <span className="release-kind-badge pre">Prerelease</span>
                            )}
                            {release.draft && (
                              <span className="release-kind-badge draft">Draft</span>
                            )}
                            {isLatest && <span className="release-latest-badge">Latest</span>}
                          </div>

                          <div className="release-entry-actions">
                            {hasNotes && (
                              <button
                                type="button"
                                className="release-notes-btn"
                                aria-expanded={isExpanded}
                                onClick={() => setExpandedId(isExpanded ? null : release.id)}
                              >
                                Notes
                                <ChevronRight
                                  size={14}
                                  style={{
                                    transform: isExpanded ? "rotate(90deg)" : undefined,
                                    transition: "transform 180ms var(--ease-pulse)",
                                  }}
                                />
                              </button>
                            )}
                          </div>
                        </div>

                        {hasNotes && isExpanded && (
                          <div className="release-notes-accordion">
                            <AssistantMarkdown content={release.body!.trim()} />
                            <div className="release-notes-footer">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText(release.tag_name);
                                  setCopiedTag(release.tag_name);
                                  window.setTimeout(() => setCopiedTag(null), 2000);
                                }}
                              >
                                {copiedTag === release.tag_name ? (
                                  <Check size={12} />
                                ) : (
                                  <Copy size={12} />
                                )}
                                {copiedTag === release.tag_name ? "Copied" : "Copy version"}
                              </button>
                              <a href={release.html_url} target="_blank" rel="noreferrer">
                                View on GitHub <ExternalLink size={12} />
                              </a>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <NoData
          text={
            analysis.releases.coverage === "unavailable"
              ? "Release data is unavailable from GitHub right now."
              : "No releases are available for this repository."
          }
        />
      )}
    </section>
  );
}
