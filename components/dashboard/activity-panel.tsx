"use client";

import { Activity } from "lucide-react";
import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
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
  { title: string; description: string; first: string; second: string | null }
> = {
  commits: {
    title: "Commit activity",
    description: "Weekly commits across the repository’s available history.",
    first: "Commits per week",
    second: null,
  },
  issues: {
    title: "Issue flow",
    description: "Issue creation and closure in the sampled issue set.",
    first: "Created · sample",
    second: "Closed · sample",
  },
  pulls: {
    title: "Pull request flow",
    description: "Pull requests opened and merged in the sampled pull request set.",
    first: "Opened · sample",
    second: "Merged · sample",
  },
  contributors: {
    title: "Contributor activity",
    description: "Unique authors observed in the latest 100 commits, grouped by month.",
    first: "Active authors · sample",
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

  const activityChart = useMemo(() => {
    if (activityView === "commits") {
      return analysis.activity.weekly.slice(-period).map((item) => ({
        label: new Date(item.week * 1000).toLocaleDateString("en", { month: "short", day: "numeric" }),
        primary: item.total,
        secondary: null,
      }));
    }
    if (activityView === "issues" || activityView === "pulls") {
      const trend = activityView === "issues" ? analysis.issues.trend : analysis.pulls.trend;
      return trend.map((item) => ({
        label: new Date(`${item.month}-01T00:00:00Z`).toLocaleDateString("en", {
          month: "short",
          year: "2-digit",
        }),
        primary: item.created,
        secondary: item.resolved,
      }));
    }
    return analysis.activity.contributorActivity.map((item) => ({
      label: new Date(`${item.month}-01T00:00:00Z`).toLocaleDateString("en", {
        month: "short",
        year: "2-digit",
      }),
      primary: item.active,
      secondary: item.new,
    }));
  }, [analysis, activityView, period]);

  const chartHasData =
    activityView === "commits"
      ? analysis.activity.weekly.length !== 0
      : activityView === "issues"
        ? analysis.issues.coverage === "sampled"
        : activityView === "pulls"
          ? analysis.pulls.sampled > 0
          : analysis.activity.contributorActivity.length > 0;

  return (
    <section className="panel activity-panel" id="analytics">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">DEVELOPMENT PACE</div>
          <h2>{chartMeta[activityView].title}</h2>
          <p>{chartMeta[activityView].description}</p>
        </div>
        <div className="chart-controls">
          <div className="chart-tabs" role="group" aria-label="Activity chart">
            {(["commits", "issues", "pulls", "contributors"] as ActivityView[]).map((view) => (
              <button
                key={view}
                type="button"
                className={activityView === view ? "selected" : ""}
                onClick={() => setActivityView(view)}
              >
                {view === "pulls" ? "PRs" : view[0].toUpperCase() + view.slice(1)}
              </button>
            ))}
          </div>
          {activityView === "commits" && (
            <div className="period-switch" role="group" aria-label="Commit reporting period">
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
      </div>
      {activityChart.length && chartHasData ? (
        <div className="chart-area">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={activityChart} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "var(--muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                minTickGap={30}
              />
              <YAxis
                tick={{ fill: "var(--muted)", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
              />
              <Tooltip
                contentStyle={{
                  background: "var(--tooltip)",
                  border: "1px solid var(--border)",
                  borderRadius: 9,
                  color: "var(--text)",
                }}
                labelStyle={{ color: "var(--muted)" }}
              />
              <Line
                type="monotone"
                dataKey="primary"
                isAnimationActive={animate}
                animationDuration={450}
                name={chartMeta[activityView].first}
                stroke="#8c7bff"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 4, fill: "#8c7bff", stroke: "var(--surface)", strokeWidth: 2 }}
              />
              {chartMeta[activityView].second && (
                <Line
                  type="monotone"
                  dataKey="secondary"
                  isAnimationActive={animate}
                  animationDuration={450}
                  name={chartMeta[activityView].second}
                  stroke="#58d4a0"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: "#58d4a0", stroke: "var(--surface)", strokeWidth: 2 }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <NoData
          text={`No ${activityView === "pulls" ? "pull request" : activityView} trend data is available.`}
        />
      )}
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
            ? `${analysis.activity.coverage === "complete" ? "Full year" : "Partial GitHub statistics"} · API updates weekly`
            : "Sampled API data · last 12 months"}
        </span>
      </div>
    </section>
  );
}
