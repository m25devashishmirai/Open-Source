"use client";

import {
  Activity, BarChart3, Bell, BookOpen, Check, Copy,
  ChevronDown, CircleHelp, Clock3, Code2, Eye, GitCommitHorizontal, GitFork,
  GitPullRequest, Github, History, LayoutDashboard, Menu, Moon, Plus, Search,
  Settings2, ShieldCheck, Star, Sun, Users, X,
} from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { calculateHealth } from "@/lib/scoring/health";
import { createReportUrl, parseReportSearch, type ReportPeriod } from "@/lib/validation/report";
import { parseRepositoryInput } from "@/lib/validation/repository";
import type { HealthScore, HistoricalResponsivenessPoint, RepositoryAnalysis } from "@/types";

const initialRepo = "facebook/react";
const periods = [12, 26, 52] as const;
type Period = ReportPeriod;
type ActivityView = "commits" | "issues" | "pulls" | "contributors";
type NavItem = "Overview" | "Analytics" | "Contributors" | "Issues" | "Releases" | "Compare" | "History" | "Settings";

const navGroups = [
  { title: "WORKSPACE", items: [
    { name: "Overview" as const, icon: LayoutDashboard },
    { name: "Analytics" as const, icon: BarChart3 },
    { name: "Contributors" as const, icon: Users },
    { name: "Issues" as const, icon: CircleHelp },
    { name: "Releases" as const, icon: GitPullRequest },
  ] },
  { title: "TOOLS", items: [
    { name: "Compare" as const, icon: Activity },
    { name: "History" as const, icon: History },
    { name: "Settings" as const, icon: Settings2 },
  ] },
];

function number(value: number): string {
  return Intl.NumberFormat("en", { notation: value > 9999 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}
function subscribeToHistory(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("pulse-history-change", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("pulse-history-change", callback);
  };
}
function readHistorySnapshot() {
  return localStorage.getItem("pulse-history") ?? "[]";
}
function parseHistory(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}
function date(value: string | null): string {
  return value ? new Date(value).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" }) : "—";
}
function duration(hours: number | null): string {
  if (hours === null) return "No data";
  if (hours < 24) return `${hours < 1 ? "<1" : Math.round(hours)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

async function fetchRepositoryAnalysis(repository: string): Promise<RepositoryAnalysis> {
  const name = parseRepositoryInput(repository);
  const response = await fetch(
    `/api/analyze/${name.split("/").map(encodeURIComponent).join("/")}`,
  );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not load repository.");
  return result as RepositoryAnalysis;
}

function HealthRing({ health }: { health: HealthScore }) {
  const score = health.score;
  return (
    <div className="health-ring" style={{ "--progress": `${score ?? 0}%` } as React.CSSProperties}>
      <div className="health-ring-inner">
        <strong>{score ?? "—"}</strong><span>out of 100</span>
      </div>
    </div>
  );
}

function ScoreLabel({ score }: { score: number | null }) {
  if (score === null) return <span className="score-pill muted">Not enough data</span>;
  const kind = score >= 70 ? "good" : score >= 40 ? "mid" : "low";
  return <span className={`score-pill ${kind}`}>{score}/100</span>;
}

export default function Dashboard() {
  const [repoInput, setRepoInput] = useState(initialRepo);
  const [analysis, setAnalysis] = useState<RepositoryAnalysis | null>(null);
  const [health, setHealth] = useState<HealthScore | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<Period>(12);
  const [activityView, setActivityView] = useState<ActivityView>("commits");
  const [section, setSection] = useState<NavItem>("Overview");
  const [dark, setDark] = useState(true);
  const [mobileMenu, setMobileMenu] = useState(false);
  const historyData = useSyncExternalStore(subscribeToHistory, readHistorySnapshot, () => "[]");
  const history = useMemo(() => parseHistory(historyData), [historyData]);
  const [compareInput, setCompareInput] = useState("");
  const [comparison, setComparison] = useState<RepositoryAnalysis[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState("");
  const [copyFeedback, setCopyFeedback] = useState("");
  const [historyResult, setHistoryResult] = useState<{
    repository: string;
    items: HistoricalResponsivenessPoint[];
    persistent: boolean;
  } | null>(null);

  const loadRepository = useCallback(async (value: string): Promise<RepositoryAnalysis | null> => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchRepositoryAnalysis(value);
      setAnalysis(result);
      setHealth(calculateHealth(result));
      setRepoInput(result.repository.full_name);
      if (typeof window !== "undefined") {
        const nextHistory = [result.repository.full_name, ...parseHistory(localStorage.getItem("pulse-history") ?? "[]").filter((name) => name.toLowerCase() !== result.repository.full_name.toLowerCase())].slice(0, 8);
        localStorage.setItem("pulse-history", JSON.stringify(nextHistory));
        window.dispatchEvent(new Event("pulse-history-change"));
      }
      return result;
    } catch (reason) {
      setError(
        reason instanceof Error && reason.name === "ZodError"
          ? "Enter a repository as owner/name or paste its GitHub URL."
          : reason instanceof Error
            ? reason.message
            : "Something went wrong while loading this repository.",
      );
      setAnalysis(null);
      setHealth(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const restoreReport = async () => {
      const report = parseReportSearch(window.location.search);
      setPeriod(report.period);
      setComparison([]);
      setCompareError("");
      const primary = await loadRepository(report.repository);
      if (!active || !primary) return;
      const results = await Promise.all(report.comparisons.map(async (repository) => {
        try {
          return await fetchRepositoryAnalysis(repository);
        } catch (reason) {
          if (active) setCompareError(reason instanceof Error ? reason.message : "Could not restore a comparison.");
          return null;
        }
      }));
      if (active) setComparison(results.filter((item): item is RepositoryAnalysis => item !== null));
    };
    void restoreReport();
    const handlePopState = () => void restoreReport();
    window.addEventListener("popstate", handlePopState);
    return () => {
      active = false;
      window.removeEventListener("popstate", handlePopState);
    };
  }, [loadRepository]);

  const historyRepository = analysis?.repository.full_name;
  useEffect(() => {
    if (!historyRepository) return;
    let active = true;
    void fetch(`/api/history?repo=${encodeURIComponent(historyRepository)}`)
      .then(async (response) => response.ok ? response.json() : { items: [], persistent: false })
      .then((result: { items?: HistoricalResponsivenessPoint[]; persistent?: boolean }) => {
        if (!active) return;
        setHistoryResult({
          repository: historyRepository,
          items: result.items ?? [],
          persistent: result.persistent ?? false,
        });
      })
      .catch(() => {
        if (active) setHistoryResult({ repository: historyRepository, items: [], persistent: false });
      });
    return () => { active = false; };
  }, [historyRepository]);

  function pushReportUrl(repository: string, comparisons: string[], selectedPeriod = period) {
    window.history.pushState(
      null,
      "",
      createReportUrl(repository, comparisons, selectedPeriod),
    );
  }

  async function submitRepositorySearch() {
    const result = await loadRepository(repoInput);
    if (result) {
      setComparison([]);
      pushReportUrl(result.repository.full_name, []);
    }
  }

  function changePeriod(weeks: Period) {
    setPeriod(weeks);
    if (analysis) {
      pushReportUrl(analysis.repository.full_name, comparison.map((item) => item.repository.full_name), weeks);
    }
  }

  async function copyReportLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyFeedback("Report link copied.");
    } catch {
      setCopyFeedback("Could not copy report link.");
    }
    window.setTimeout(() => setCopyFeedback(""), 3000);
  }

  const activityChart = useMemo(() => {
    if (!analysis) return [];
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
        label: new Date(`${item.month}-01T00:00:00Z`).toLocaleDateString("en", { month: "short", year: "2-digit" }),
        primary: item.created,
        secondary: item.resolved,
      }));
    }
    return analysis.activity.contributorActivity.map((item) => ({
      label: new Date(`${item.month}-01T00:00:00Z`).toLocaleDateString("en", { month: "short", year: "2-digit" }),
      primary: item.active,
      secondary: item.new,
    }));
  }, [analysis, activityView, period]);

  const chartMeta: Record<ActivityView, { title: string; description: string; first: string; second: string | null }> = {
    commits: { title: "Commit activity", description: "Weekly commits across the repository’s available history.", first: "Commits per week", second: null },
    issues: { title: "Issue flow", description: "Issue creation and closure in the sampled issue set.", first: "Created · sample", second: "Closed · sample" },
    pulls: { title: "Pull request flow", description: "Pull requests opened and merged in the sampled pull request set.", first: "Opened · sample", second: "Merged · sample" },
    contributors: { title: "Contributor activity", description: "Unique authors observed in the latest 100 commits, grouped by month.", first: "Active authors · sample", second: "New in sample" },
  };
  const chartHasData =
    activityView === "commits" ? analysis?.activity.weekly.length !== 0 :
    activityView === "issues" ? analysis?.issues.coverage === "sampled" :
    activityView === "pulls" ? (analysis?.pulls.sampled ?? 0) > 0 :
    (analysis?.activity.contributorActivity.length ?? 0) > 0;
  const stableReleaseDates = (analysis?.releases.items ?? [])
    .filter((release) => !release.draft && !release.prerelease && release.published_at)
    .map((release) => new Date(release.published_at as string).getTime())
    .sort((a, b) => a - b);
  const averageReleaseGap = stableReleaseDates.length > 1
    ? (stableReleaseDates[stableReleaseDates.length - 1] - stableReleaseDates[0]) / (stableReleaseDates.length - 1) / 86_400_000
    : null;

  async function addComparison() {
    let clean: string;
    try {
      clean = parseRepositoryInput(compareInput);
    } catch {
      setCompareError("Use a public repository in owner/repository format.");
      return;
    }
    if (allCompared.some((item) => item.repository.full_name.toLowerCase() === clean.toLowerCase())) return;
    if (allCompared.length >= 3) {
      setCompareError("Compare up to three repositories, including the current repository.");
      return;
    }
    setCompareLoading(true);
    setCompareError("");
    try {
      const result = await fetchRepositoryAnalysis(clean);
      const next = [...comparison, result].slice(0, 2);
      setComparison(next);
      pushReportUrl(analysis?.repository.full_name ?? initialRepo, next.map((item) => item.repository.full_name));
      setCompareInput("");
    } catch (reason) {
      setCompareError(reason instanceof Error ? reason.message : "Comparison failed.");
    } finally {
      setCompareLoading(false);
    }
  }

  const allCompared = [...(analysis ? [analysis] : []), ...comparison].slice(0, 3);
  const relevantHistory = analysis && historyResult?.repository.toLowerCase() === analysis.repository.full_name.toLowerCase()
    ? historyResult
    : null;
  const historyItems = relevantHistory?.items ?? [];
  const historyPersistent = relevantHistory?.persistent ?? false;

  return (
    <div className={`app-shell ${dark ? "theme-dark" : "theme-light"}`}>
      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <div className="brand"><div className="brand-mark"><Activity size={18} strokeWidth={2.6} /></div><span>pulse<span className="brand-dot">.</span></span><button className="mobile-close icon-button" onClick={() => setMobileMenu(false)} aria-label="Close menu"><X size={18} /></button></div>
        <button className="workspace-switch"><span className="workspace-avatar"><Code2 size={16} /></span><span className="workspace-copy"><strong>Open source</strong><small>Personal workspace</small></span><ChevronDown size={15} /></button>
        <div className="nav-groups">
          {navGroups.map((group) => <div className="nav-group" key={group.title}>
            <div className="nav-label">{group.title}</div>
            {group.items.map(({ name, icon: Icon }) => <button key={name} onClick={() => { setSection(name); setMobileMenu(false); if (name === "Compare") document.getElementById("compare")?.scrollIntoView({ behavior: "smooth" }); else if (name === "Overview") window.scrollTo({ top: 0, behavior: "smooth" }); else document.getElementById(name.toLowerCase())?.scrollIntoView({ behavior: "smooth" }); }} className={`nav-item ${section === name ? "active" : ""}`}><Icon size={17} strokeWidth={1.8} /><span>{name}</span>{name === "Compare" && comparison.length > 0 && <span className="nav-count">{comparison.length + 1}</span>}</button>)}
          </div>)}
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-tip"><div className="tip-icon"><ShieldCheck size={17} /></div><strong>Data, with context</strong><p>Every metric includes its coverage and sampling limits.</p><button onClick={() => setSection("Settings")}>How scoring works <span>↗</span></button></div>
          <button className="profile-button"><div className="profile-avatar">P</div><span><strong>Project explorer</strong><small>Free plan</small></span><Settings2 size={16} /></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu icon-button" onClick={() => setMobileMenu(true)} aria-label="Open menu"><Menu size={19} /></button>
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{section}</strong></div>
          <div className="top-actions"><span className="status-indicator"><i /> GitHub API connected</span><button className="icon-button" aria-label="Notifications"><Bell size={17} /></button><button className="icon-button theme-toggle" onClick={() => setDark(!dark)} aria-label="Toggle theme">{dark ? <Sun size={17} /> : <Moon size={17} />}</button><div className="top-avatar">P</div></div>
        </header>

        <div className="content">
          <div className="page-heading" id="overview">
            <div><div className="eyebrow"><span className="eyebrow-mark" /> OPEN SOURCE INTELLIGENCE</div><h1>Project overview</h1><p>Know the health of the software you depend on.</p></div>
            <form className="search-form" onSubmit={(event) => { event.preventDefault(); void submitRepositorySearch(); }}>
              <Search size={17} /><input value={repoInput} onChange={(event) => setRepoInput(event.target.value)} aria-label="GitHub repository" placeholder="owner / repository" /><span className="search-divider" /><button type="submit" disabled={loading}>{loading ? <span className="spinner" /> : "Analyze"}<span className="search-shortcut">↵</span></button>
            </form>
          </div>

          {error && <div className="error-banner" role="alert"><CircleHelp size={18} /><div><strong>Couldn’t load repository</strong><span>{error}</span></div><button onClick={() => void loadRepository(repoInput)}>Try again</button></div>}

          {loading && !analysis ? <div className="loading-panel"><div className="spinner large" /><strong>Gathering repository signals</strong><span>Fetching activity, issues, contributors, and releases from GitHub…</span></div> : null}
          {!analysis && !loading && error ? <div className="empty-panel"><Github size={32} /><strong>Your next repository, in focus.</strong><span>Search for any public GitHub repository to get started.</span></div> : null}

          {analysis && health && <>
            <div className="repo-header">
              <div className="repo-identity"><Image src={analysis.repository.owner.avatar_url} alt="" width={38} height={38} unoptimized className="repo-avatar" /><div><div className="repo-name"><a href={analysis.repository.html_url} target="_blank" rel="noreferrer">{analysis.repository.full_name}</a><span className="public-badge">PUBLIC</span></div><p>{analysis.repository.description || "No description provided."}</p></div></div>
              <div className="repo-meta"><span><Star size={15} />{number(analysis.repository.stargazers_count)}</span><span><GitFork size={15} />{number(analysis.repository.forks_count)}</span><span><Eye size={15} />{number(analysis.repository.watchers_count)}</span><span><Code2 size={15} />{analysis.repository.language ?? "—"}</span><span>{analysis.repository.license?.spdx_id ?? analysis.repository.license?.name ?? "No license"}</span><span className="repo-created">Created {date(analysis.repository.created_at)}</span></div>
            </div>
            {history.length > 0 && <div className="recent-searches" id="history"><History size={13} /><span>RECENT</span>{history.slice(0, 5).map((name) => <button key={name} onClick={() => void loadRepository(name)}>{name}</button>)}</div>}

            <section className="health-overview">
              <div className="health-main">
                <div className="section-title-row"><div><div className="eyebrow">PROJECT HEALTH</div><h2>Health score</h2></div><span className="heuristic-label"><ShieldCheck size={14} /> Analytical heuristic</span></div>
                <div className="health-content"><HealthRing health={health} /><div className="health-explainer"><strong>{health.score === null ? "Not enough data yet" : health.score >= 75 ? "Looking healthy" : health.score >= 50 ? "Room to improve" : "Needs attention"}</strong><p>Based on {health.metrics.filter((metric) => metric.score !== null).length} of 6 weighted signals. Missing data is excluded, not scored as zero.</p><div className="confidence" title="Sum of the weights for metrics with available data."><span>Metric coverage</span><div className="confidence-track"><i style={{ width: `${health.coverage}%` }} /></div><b>{health.coverage}%</b></div><small className="coverage-help">Sum of weights for metrics with available data.</small></div></div>
              </div>
              <div className="score-breakdown"><div className="breakdown-header"><strong>Score breakdown</strong><span>WEIGHTED METRICS</span></div>{health.metrics.map((metric) => <div className="metric-row" key={metric.key} title={metric.explanation}><span className={`metric-dot ${metric.score === null ? "unknown" : metric.score >= 70 ? "green" : metric.score >= 40 ? "amber" : "red"}`} /><span className="metric-label">{metric.label}</span><div className="metric-bar"><i style={{ width: `${metric.score ?? 0}%` }} className={metric.score !== null && metric.score >= 70 ? "green" : ""} /></div><ScoreLabel score={metric.score} /></div>)}</div>
            </section>

            <section className="kpi-grid" aria-label="Repository key metrics">
              <Kpi icon={<GitCommitHorizontal size={17} />} label="Commits · 12 weeks" value={number(analysis.activity.weekly.slice(-12).reduce((sum, item) => sum + item.total, 0))} detail={analysis.activity.coverage === "complete" ? "52 weeks available" : `${analysis.activity.weekly.length} weeks available`} accent="blue" />
              <Kpi icon={<Clock3 size={17} />} label="Median first response" value={duration(analysis.issues.medianFirstResponseHours)} detail={`${analysis.issues.responses} observed replies`} accent="violet" />
              <Kpi icon={<CircleHelp size={17} />} label="Open issues · sample" value={number(analysis.issues.open)} detail={`${analysis.issues.sampled} issues sampled`} accent="amber" />
              <Kpi icon={<Users size={17} />} label="Contributors sampled" value={number(analysis.contributors.totalSampled)} detail="Top contributors returned" accent="green" />
            </section>

            <section className="panel activity-panel" id="analytics">
              <div className="panel-heading"><div><div className="eyebrow">DEVELOPMENT PACE</div><h2>{chartMeta[activityView].title}</h2><p>{chartMeta[activityView].description}</p></div><div className="chart-controls"><div className="chart-tabs" role="group" aria-label="Activity chart">{(["commits", "issues", "pulls", "contributors"] as ActivityView[]).map((view) => <button key={view} className={activityView === view ? "selected" : ""} onClick={() => setActivityView(view)}>{view === "pulls" ? "PRs" : view[0].toUpperCase() + view.slice(1)}</button>)}</div>{activityView === "commits" && <div className="period-switch" role="group" aria-label="Commit reporting period">{periods.map((weeks) => <button className={period === weeks ? "selected" : ""} key={weeks} onClick={() => changePeriod(weeks)}>{weeks === 52 ? "1Y" : `${weeks}W`}</button>)}</div>}</div></div>
              {activityChart.length && chartHasData ? <div className="chart-area"><ResponsiveContainer width="100%" height="100%"><LineChart data={activityChart} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={30} /><YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} /><Tooltip contentStyle={{ background: "var(--tooltip)", border: "1px solid var(--border)", borderRadius: 9, color: "var(--text)" }} labelStyle={{ color: "var(--muted)" }} /><Line type="monotone" dataKey="primary" name={chartMeta[activityView].first} stroke="#8c7bff" strokeWidth={2.5} dot={false} activeDot={{ r: 4, fill: "#8c7bff", stroke: "var(--surface)", strokeWidth: 2 }} />{chartMeta[activityView].second && <Line type="monotone" dataKey="secondary" name={chartMeta[activityView].second} stroke="#58d4a0" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: "#58d4a0", stroke: "var(--surface)", strokeWidth: 2 }} />}</LineChart></ResponsiveContainer></div> : <NoData text={`No ${activityView === "pulls" ? "pull request" : activityView} trend data is available.`} />}
              <div className="chart-footer"><span><i className="legend-dot" /> {chartMeta[activityView].first}{chartMeta[activityView].second && <> <i className="legend-dot second" /> {chartMeta[activityView].second}</>}</span><span>{activityView === "commits" ? `${analysis.activity.coverage === "complete" ? "Full year" : "Partial GitHub statistics"} · API updates weekly` : "Sampled API data · last 12 months"}</span></div>
            </section>

            <div className="two-column">
              <section className="panel issue-panel" id="issues">
                <div className="panel-heading compact"><div><div className="eyebrow">COMMUNITY RESPONSE</div><h2>Issue health</h2></div><span className="outline-tag">SAMPLE · {analysis.issues.sampled}</span></div>
                <div className="response-stats"><div><span>Median first response</span><strong>{duration(analysis.issues.medianFirstResponseHours)}</strong><small>{analysis.issues.responses} observed replies · Average {duration(analysis.issues.averageFirstResponseHours)}</small></div><div><span>Median time to close</span><strong>{analysis.issues.medianClosingDays === null ? "No data" : `${analysis.issues.medianClosingDays.toFixed(1)}d`}</strong><small>Average {analysis.issues.averageClosingDays === null ? "—" : `${analysis.issues.averageClosingDays.toFixed(1)}d`}</small></div></div>
                <div className="issue-distribution"><div className="distribution-label"><span>Sampled issue status</span><strong>{analysis.issues.open} open <i /> {analysis.issues.closed} closed</strong></div><div className="distribution-bar"><i style={{ width: `${analysis.issues.sampled ? analysis.issues.open / analysis.issues.sampled * 100 : 0}%` }} /></div></div>
                <div className="unanswered-row"><span><span className="unanswered-dot" />No reply observed in sample</span><strong>{analysis.issues.responseOutcomes.confirmedNoReply} total · {analysis.issues.unanswered} open</strong></div>
                <div className="unanswered-row"><span><span className="unanswered-dot incomplete-dot" />Incomplete comment coverage</span><strong>{analysis.issues.responseOutcomes.incomplete}</strong></div>
                <p className="footnote">First response uses the earliest human issue comment, excluding the issue author, bots, and pull requests. Up to 10 recent issues are checked individually (4 concurrent requests, one page each); incomplete comment coverage is excluded from unanswered counts.</p>
              </section>

              <section className="panel contributors-panel" id="contributors">
                <div className="panel-heading compact"><div><div className="eyebrow">PEOPLE POWERING THIS PROJECT</div><h2>Top contributors</h2></div><span className="outline-tag">TOP {analysis.contributors.top.length}</span></div>
                {analysis.contributors.top.length ? <div className="contributor-list">{analysis.contributors.top.slice(0, 5).map((person, index) => <a className="contributor-row" href={person.html_url} key={person.login} target="_blank" rel="noreferrer"><span className="contributor-rank">{String(index + 1).padStart(2, "0")}</span><Image src={person.avatar_url} alt="" width={23} height={23} unoptimized /><span className="contributor-name">{person.login}</span><div className="contribution-track"><i style={{ width: `${Math.max(4, person.contributions / Math.max(analysis.contributors.top[0]?.contributions ?? 1, 1) * 100)}%` }} /></div><strong>{number(person.contributions)}</strong></a>)}</div> : <NoData text="Contributor data is unavailable for this repository." />}
                <p className="footnote">GitHub returns a ranked top-contributors sample (up to 100). Contribution counts are not lifetime totals for every contributor.</p>
              </section>
            </div>

            <section className="panel history-panel" aria-labelledby="responsiveness-history-title">
              <div className="panel-heading compact"><div><div className="eyebrow">LONGITUDINAL VIEW</div><h2 id="responsiveness-history-title">Historical responsiveness</h2><p>Median first-response time in saved analysis snapshots.</p></div><span className="outline-tag">{historyItems.length} SNAPSHOTS</span></div>
              {historyItems.length === 0 ? <NoData text={historyPersistent ? "No historical snapshots yet. Future analyses will be saved when MongoDB is configured." : "Historical responsiveness requires an optional MongoDB connection."} /> : historyItems.length === 1 ? <div className="history-single"><strong>{duration(historyItems[0].medianFirstResponseHours)}</strong><span>{date(historyItems[0].capturedAt)} · {historyItems[0].observedReplies === null ? "Reply count unavailable" : `${historyItems[0].observedReplies} observed replies`}</span><small>{historyItems[0].methodology === "legacy-repository-comments" ? "Previous sampling method: latest repository-wide comments." : historyItems[0].methodology === "issue-specific-v1" ? "Issue-specific comment sampling." : "Sampling method unknown."}</small></div> : <>
                {historyItems.some((point) => point.medianFirstResponseHours !== null) ? <div className="history-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={historyItems} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="capturedAt" tickFormatter={(value: string) => new Date(value).toLocaleDateString("en", { month: "short", day: "numeric" })} tick={{ fill: "var(--muted)", fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={30} /><YAxis tickFormatter={(value: number) => duration(value)} tick={{ fill: "var(--muted)", fontSize: 10 }} tickLine={false} axisLine={false} /><Tooltip content={(props) => {
                  const point = props.payload?.[0]?.payload as HistoricalResponsivenessPoint | undefined;
                  if (!props.active || !point) return null;
                  return <div className="history-tooltip"><strong>{date(point.capturedAt)}</strong><span>Median first response: {duration(point.medianFirstResponseHours)}</span><span>{point.observedReplies === null ? "Reply count unavailable" : `${point.observedReplies} observed replies`}</span><small>{point.methodology === "legacy-repository-comments" ? "Previous sampling method" : point.methodology === "issue-specific-v1" ? "Issue-specific sampling" : "Sampling method unknown"}</small></div>;
                }} /><Line type="monotone" dataKey="medianFirstResponseHours" name="Median first response (hours)" stroke="#8c7bff" strokeWidth={2.5} dot={{ r: 4 }} connectNulls={false} /></LineChart></ResponsiveContainer></div> : <NoData text="Saved snapshots do not contain usable response-time observations." />}
                {historyItems.some((point) => point.methodology === "legacy-repository-comments") && <p className="footnote">Older snapshots use the previous repository-wide comment sample. The methodology changed, so values across this boundary are not directly comparable.</p>}
                {historyItems.some((point) => point.methodology === "issue-specific-v1") && <p className="footnote">New sampling checks up to 10 issues individually. Reply counts are shown in each chart point’s tooltip.</p>}
              </>}
            </section>

            <section className="panel releases-panel" id="releases">
              <div className="panel-heading compact"><div><div className="eyebrow">SHIPPING & STABILITY</div><h2>Release history</h2></div><a className="text-link" href={`${analysis.repository.html_url}/releases`} target="_blank" rel="noreferrer">View all releases ↗</a></div>
              {analysis.releases.items.length ? <div className="release-list">{analysis.releases.items.slice(0, 4).map((release, index) => <a href={release.html_url} target="_blank" rel="noreferrer" className="release-row" key={release.id}><div className={`release-icon ${release.prerelease ? "pre" : ""}`}>{release.draft ? <BookOpen size={16} /> : <Check size={16} />}</div><div className="release-details"><strong>{release.name || release.tag_name}</strong><span>{release.tag_name}{release.prerelease ? " · Prerelease" : release.draft ? " · Draft" : " · Stable release"}</span></div><span className="release-date">{date(release.published_at)}</span>{index === 0 && !release.draft && <span className="latest-tag">LATEST</span>}</a>)}</div> : <NoData text={analysis.releases.coverage === "unavailable" ? "Release data is unavailable from GitHub right now." : "No releases have been published."} />}
              <div className="release-summary"><span><span className="release-summary-icon"><GitPullRequest size={14} /></span>{analysis.releases.coverage === "unavailable" ? "Release frequency unavailable" : `${analysis.releases.monthly.reduce((total, item) => total + item.count, 0)} releases in latest 12 months · ${analysis.releases.totalSampled} sampled`}</span><span>Avg. stable cadence: <strong>{averageReleaseGap === null ? "—" : `${averageReleaseGap.toFixed(0)} days`}</strong> · latest {date(analysis.releases.latest?.published_at ?? null)}</span></div>
            </section>

            <section className="panel compare-panel" id="compare">
              <div className="panel-heading"><div><div className="eyebrow">SIDE BY SIDE</div><h2>Compare repositories</h2><p>Benchmark up to three projects using the same signals.</p></div><div className="report-actions"><button className="copy-report-button" type="button" onClick={() => void copyReportLink()}><Copy size={14} />Copy report link</button><span className="outline-tag">{allCompared.length} / 3</span><span className="sr-only" aria-live="polite">{copyFeedback}</span></div></div>
              <form className="compare-form" onSubmit={(event) => { event.preventDefault(); void addComparison(); }}><Search size={16} /><input value={compareInput} onChange={(event) => setCompareInput(event.target.value)} placeholder="Add a repository · e.g. vercel/next.js" aria-label="Repository to compare" /><button type="submit" disabled={compareLoading || allCompared.length >= 3}>{compareLoading ? <span className="spinner" /> : <><Plus size={15} /> Add repository</>}</button></form>
              {compareError && <p className="inline-error">{compareError}</p>}
              {copyFeedback && <p className="copy-feedback" role="status">{copyFeedback}</p>}
              {allCompared.length > 0 && <><div className="comparison-chart"><div className="eyebrow">HEALTH SCORE COMPARISON · OUT OF 100</div><div className="comparison-chart-area"><ResponsiveContainer width="100%" height="100%"><BarChart data={allCompared.map((item) => ({ repository: item.repository.full_name, health: calculateHealth(item).score ?? 0 }))} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="repository" tick={{ fill: "var(--muted)", fontSize: 10 }} tickLine={false} axisLine={false} /><YAxis domain={[0, 100]} tick={{ fill: "var(--muted)", fontSize: 10 }} tickLine={false} axisLine={false} /><Tooltip contentStyle={{ background: "var(--tooltip)", border: "1px solid var(--border)", borderRadius: 9, color: "var(--text)" }} /><Bar dataKey="health" name="Health score" fill="#8978ff" radius={[4, 4, 0, 0]} maxBarSize={56} /></BarChart></ResponsiveContainer></div></div><div className="comparison-table-wrap"><table className="comparison-table"><thead><tr><th>REPOSITORY</th><th>HEALTH</th><th>METRIC COVERAGE</th><th>STARS</th><th>FORKS</th><th>12W COMMITS</th><th>MEDIAN RESPONSE</th><th>CONTRIBUTORS</th><th>12M RELEASES</th></tr></thead><tbody>{allCompared.map((item, index) => { const score = calculateHealth(item); return <tr key={item.repository.id}><td><span className="table-repo"><Image src={item.repository.owner.avatar_url} alt="" width={21} height={21} unoptimized /><strong>{item.repository.full_name}</strong>{index === 0 && <small>Current</small>}</span></td><td><ScoreLabel score={score.score} /></td><td>{score.coverage}%</td><td>{number(item.repository.stargazers_count)}</td><td>{number(item.repository.forks_count)}</td><td>{number(item.activity.weekly.slice(-12).reduce((sum, week) => sum + week.total, 0))}</td><td>{duration(item.issues.medianFirstResponseHours)}</td><td>{item.contributors.totalSampled}</td><td>{item.releases.coverage === "unavailable" ? "—" : item.releases.monthly.reduce((total, release) => total + release.count, 0)}</td></tr>; })}</tbody></table></div></>}
            </section>

            <section className="methodology" id="settings"><div className="methodology-icon"><ShieldCheck size={17} /></div><div><strong>How this score works</strong><p>Activity 20% · issue responsiveness 20% · issue resolution 15% · contributor activity 15% · release recency 15% · community engagement 15%. Metric coverage is the sum of weights for metrics with available data; unavailable signals are omitted and remaining weights are renormalized. Release recency measures time since the latest published stable release. This is a comparative heuristic, not an official GitHub metric.</p></div><a href="https://docs.github.com/en/rest" target="_blank" rel="noreferrer">API notes ↗</a></section>
            <footer className="page-footer"><span><Github size={14} /> Powered by the GitHub REST API</span><span>Analyzed {new Date(analysis.analyzedAt).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })} · Cache {analysis.cache.source} · <a href="https://docs.github.com/en/rest" target="_blank" rel="noreferrer">Data methodology</a></span></footer>
          </>}
        </div>
      </main>
      {mobileMenu && <button className="mobile-overlay" onClick={() => setMobileMenu(false)} aria-label="Close navigation" />}
    </div>
  );
}

function Kpi({ icon, label, value, detail, accent }: { icon: React.ReactNode; label: string; value: string; detail: string; accent: string }) {
  return <div className="kpi-card"><div className={`kpi-icon ${accent}`}>{icon}</div><div className="kpi-label">{label}</div><strong className="kpi-value">{value}</strong><div className="kpi-detail">{detail}</div><span className={`kpi-spark ${accent}`}><i /><i /><i /><i /><i /><i /><i /></span></div>;
}

function NoData({ text }: { text: string }) {
  return <div className="no-data"><span><Activity size={17} /></span>{text}</div>;
}
