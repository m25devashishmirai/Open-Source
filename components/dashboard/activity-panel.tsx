"use client";

import { Activity } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { RepositoryAnalysis } from "@/types";
import { periods, type ActivityView, type Period } from "./formatters";
import { useReducedMotion } from "./use-reduced-motion";

const chartMeta: Record<
  ActivityView,
  { title: string; unit: string; first: string; second: string | null }
> = {
  commits: {
    title: "Commit activity",
    unit: "commits",
    first: "Commits",
    second: null,
  },
  issues: {
    title: "Issue flow",
    unit: "issues",
    first: "Created",
    second: "Closed",
  },
  pulls: {
    title: "Pull request flow",
    unit: "PRs",
    first: "Opened",
    second: "Merged",
  },
  contributors: {
    title: "Contributor activity",
    unit: "active authors",
    first: "Active authors",
    second: "New in sample",
  },
};

export function NoData({ text }: { text: string }) {
  return (
    <div className="no-data">
      <span>
        <Activity size={17} />
      </span>
      {text}
    </div>
  );
}

interface ActivityPanelProps {
  analysis: RepositoryAnalysis;
  period: Period;
  onChangePeriod: (weeks: Period) => void;
}

export function ActivityPanel({ analysis, period, onChangePeriod }: ActivityPanelProps) {
  const animate = !useReducedMotion();
  const [activityView, setActivityView] = useState<ActivityView>("commits");
  const [nowMs] = useState(() => Date.now());

  const { chartData, totalValue, deltaPct, hasPartialFinalWeek } = useMemo(() => {
    if (activityView === "commits") {
      const allWeeks = analysis.activity.weekly;
      const sliced = allWeeks.slice(-period);
      const lastWeek = sliced.at(-1);
      const lastIsPartial = Boolean(
        lastWeek && lastWeek.week * 1000 + 7 * 86_400_000 > nowMs,
      );

      const data = sliced.map((item, idx) => ({
        label: new Date(item.week * 1000).toLocaleDateString("en", {
          month: "short",
          day: "numeric",
        }),
        primary: item.total,
        secondary: null as number | null,
        isPartial: idx === sliced.length - 1 && lastIsPartial,
      }));

      const total = sliced.reduce((sum, item) => sum + item.total, 0);

      // Compute previous-period delta only when complete prior period exists (excluding partial final week)
      let pct: number | null = null;
      const completeEnd = lastIsPartial ? allWeeks.length - 1 : allWeeks.length;
      if (completeEnd >= period * 2) {
        const currentSlice = allWeeks.slice(completeEnd - period, completeEnd);
        const prevSlice = allWeeks.slice(completeEnd - period * 2, completeEnd - period);
        const curSum = currentSlice.reduce((s, w) => s + w.total, 0);
        const prevSum = prevSlice.reduce((s, w) => s + w.total, 0);
        if (prevSum > 0) {
          pct = Math.round(((curSum - prevSum) / prevSum) * 100);
        }
      }

      return { chartData: data, totalValue: total, deltaPct: pct, hasPartialFinalWeek: lastIsPartial };
    }

    if (activityView === "issues" || activityView === "pulls") {
      const trend = activityView === "issues" ? analysis.issues.trend : analysis.pulls.trend;
      const data = trend.map((item) => ({
        label: new Date(`${item.month}-01T00:00:00Z`).toLocaleDateString("en", {
          month: "short",
          year: "2-digit",
        }),
        primary: item.created,
        secondary: item.resolved,
        isPartial: false,
      }));
      const total = trend.reduce((sum, item) => sum + item.created, 0);
      return { chartData: data, totalValue: total, deltaPct: null, hasPartialFinalWeek: false };
    }

    const data = analysis.activity.contributorActivity.map((item) => ({
      label: new Date(`${item.month}-01T00:00:00Z`).toLocaleDateString("en", {
        month: "short",
        year: "2-digit",
      }),
      primary: item.active,
      secondary: item.new,
      isPartial: false,
    }));
    const peakActive = analysis.activity.contributorActivity.reduce(
      (max, item) => Math.max(max, item.active),
      0,
    );
    return {
      chartData: data,
      totalValue: peakActive,
      deltaPct: null,
      hasPartialFinalWeek: false,
    };
  }, [analysis, activityView, nowMs, period]);

  const chartHasData =
    activityView === "commits"
      ? analysis.activity.weekly.length > 0
      : activityView === "issues"
        ? analysis.issues.coverage === "sampled"
        : activityView === "pulls"
          ? analysis.pulls.sampled > 0
          : analysis.activity.contributorActivity.length > 0;

  return (
    <section className="panel activity-panel-v2" id="analytics">
      <div className="activity-header-row">
        <div>
          <h2>{chartMeta[activityView].title}</h2>
          <div className="activity-underline-tabs" role="tablist" aria-label="Activity chart">
            {(["commits", "issues", "pulls", "contributors"] as ActivityView[]).map((view) => (
              <button
                key={view}
                type="button"
                role="tab"
                aria-selected={activityView === view}
                data-active={activityView === view}
                onClick={() => setActivityView(view)}
              >
                {view === "pulls" ? "PRs" : view[0].toUpperCase() + view.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {activityView === "commits" && (
          <div className="period-segmented" role="group" aria-label="Commit reporting period">
            {periods.map((weeks) => (
              <button
                type="button"
                className={period === weeks ? "selected" : ""}
                key={weeks}
                onClick={() => onChangePeriod(weeks)}
              >
                {weeks === 52 ? "1Y" : `${weeks}W`}
              </button>
            ))}
          </div>
        )}
      </div>

      {chartHasData ? (
        <>
          <div className="activity-kpi-row">
            <strong className="activity-primary-num">
              {totalValue.toLocaleString()} <span>{chartMeta[activityView].unit}</span>
            </strong>
            {deltaPct !== null && (
              <span className={`activity-delta ${deltaPct >= 0 ? "up" : "down"}`}>
                {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`} vs prior {period}w
              </span>
            )}
            {hasPartialFinalWeek && (
              <span
                className="partial-badge"
                title="The latest weekly bucket is still in progress."
              >
                Partial week
              </span>
            )}
          </div>

          <div className="activity-chart-area">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="pulse-iris-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--purple)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--purple)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="pulse-green-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--green)" stopOpacity={0.2} />
                    <stop offset="100%" stopColor="var(--green)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--muted)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={34}
                />
                <YAxis
                  tick={{ fill: "var(--muted)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  cursor={{ stroke: "var(--muted)", strokeDasharray: "4 4", strokeWidth: 1 }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const point = payload[0].payload as {
                      label: string;
                      primary: number;
                      secondary: number | null;
                      isPartial: boolean;
                    };
                    return (
                      <div className="chart-compact-tooltip">
                        <div>
                          <strong>{point.label}</strong>
                          {" · "}
                          <span>
                            {point.primary.toLocaleString()} {chartMeta[activityView].first.toLowerCase()}
                          </span>
                          {point.secondary !== null && chartMeta[activityView].second && (
                            <span>
                              {" · "}
                              {point.secondary.toLocaleString()}{" "}
                              {chartMeta[activityView].second.toLowerCase()}
                            </span>
                          )}
                        </div>
                        {point.isPartial && (
                          <small>Current week in progress (partial data)</small>
                        )}
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="primary"
                  name={chartMeta[activityView].first}
                  stroke="var(--purple)"
                  strokeWidth={2.5}
                  fill="url(#pulse-iris-area)"
                  dot={false}
                  activeDot={{ r: 5, fill: "var(--purple)", stroke: "var(--surface)", strokeWidth: 2 }}
                  isAnimationActive={animate}
                  animationDuration={750}
                />
                {chartMeta[activityView].second && (
                  <Area
                    type="monotone"
                    dataKey="secondary"
                    name={chartMeta[activityView].second}
                    stroke="var(--green)"
                    strokeWidth={2}
                    fill="url(#pulse-green-area)"
                    dot={false}
                    activeDot={{ r: 4, fill: "var(--green)", stroke: "var(--surface)", strokeWidth: 2 }}
                    isAnimationActive={animate}
                    animationDuration={750}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="chart-footer">
            <span>
              <i className="legend-dot" /> {chartMeta[activityView].first}
              {chartMeta[activityView].second && (
                <>
                  {" "}
                  <i className="legend-dot second" /> {chartMeta[activityView].second}
                </>
              )}
            </span>
            <span>
              {activityView === "commits"
                ? `Last ${period} weeks · ${analysis.activity.coverage === "complete" ? "52 weeks available" : "Partial GitHub statistics"}`
                : "Sampled API data · last 12 months"}
            </span>
          </div>
        </>
      ) : (
        <NoData
          text={`No ${activityView === "pulls" ? "pull request" : activityView} trend data is available.`}
        />
      )}
    </section>
  );
}
