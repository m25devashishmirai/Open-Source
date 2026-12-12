"use client";

import {
  CircleHelp,
  Code2,
  Eye,
  GitFork,
  Github,
  History,
  Pause,
  Play,
  Sparkles,
  Search,
  ShieldCheck,
  Star,
} from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ActivityPanel } from "./activity-panel";
import { ArchitecturePanel } from "./architecture-panel";
import { CommandPalette } from "./command-palette";
import { ComparePanel } from "./compare-panel";
import { DiagnosticsPanel } from "./diagnostics-panel";
import { formatDate, formatNumber, getSessionGitHubToken, type NavItem } from "./formatters";
import { HealthOverview, KpiGrid } from "./health-overview";
import { HistoricalResponsivenessPanel, ReleasesPanel } from "./history-and-releases-panels";
import { ContributorsPanel, IssueHealthPanel } from "./issue-and-contributor-panels";
import { ParticleWave } from "./particle-wave";
import { RepositoryAssistant } from "./repository-assistant";
import { useReducedMotion } from "./use-reduced-motion";
import { Sidebar } from "./sidebar";
import { TokenModal } from "./token-modal";
import { Topbar } from "./topbar";
import { useDashboardData } from "./use-dashboard-data";

function subscribeToToken(callback: () => void) {
  window.addEventListener("pulse-token-change", callback);
  return () => window.removeEventListener("pulse-token-change", callback);
}

export default function Dashboard() {
  const {
    repoInput,
    setRepoInput,
    analysis,
    health,
    loading,
    error,
    period,
    changePeriod,
    history,
    compareInput,
    setCompareInput,
    comparison,
    allCompared,
    compareLoading,
    compareError,
    copyFeedback,
    loadRepository,
    selectRepository,
    submitRepositorySearch,
    addComparison,
    copyReportLink,
    historyItems,
    historyPersistent,
  } = useDashboardData();

  const [section, setSection] = useState<NavItem>("Overview");
  const [dark, setDark] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [paused, setPaused] = useState(false);
  const reducedMotion = useReducedMotion();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const hasSessionToken = useSyncExternalStore(
    subscribeToToken,
    () => Boolean(getSessionGitHubToken()),
    () => false,
  );

  const handleSelectSection = useCallback((name: NavItem) => {
    setSection(name);
    setMobileMenu(false);
    const behavior = reducedMotion ? "instant" : "smooth";
    if (name === "Compare") {
      document.getElementById("compare")?.scrollIntoView({ behavior });
    } else if (name === "Overview") {
      window.scrollTo({ top: 0, behavior });
    } else {
      document.getElementById(name.toLowerCase())?.scrollIntoView({ behavior });
    }
  }, [reducedMotion]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className={`app-shell ${dark ? "theme-dark" : "theme-light"}${collapsed ? " sidebar-collapsed" : ""}`}>
      <Sidebar
        section={section}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((value) => !value)}
        onSelectSection={handleSelectSection}
        comparisonCount={comparison.length}
        mobileMenu={mobileMenu}
        onCloseMobileMenu={() => setMobileMenu(false)}
      />

      <main className="main-area">
        <Topbar
          section={section}
          dark={dark}
          hasSessionToken={hasSessionToken}
          onToggleTheme={() => setDark((prev) => !prev)}
          onOpenMobileMenu={() => setMobileMenu(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onOpenTokenModal={() => setTokenModalOpen(true)}
        />

        <div className="content">
          <div className="page-heading signature-hero" id="overview">
            <div className="signature-art"><ParticleWave paused={paused} /></div>
            {!reducedMotion && (
              <button className="icon-button signature-playback" type="button"
                onClick={() => setPaused((value) => !value)}
                aria-label={paused ? "Play particle animation" : "Pause particle animation"}>
                {paused ? <Play size={16} /> : <Pause size={16} />}
              </button>
            )}
            <div className="signature-intro">
              <div className="eyebrow">
                <span className="eyebrow-mark" /> PULSE SIGNATURE EDITION 2.0
              </div>
              <h1>Project overview</h1>
              <p>Explore the health and architecture of any public GitHub repository.</p>
              <form
                className="search-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitRepositorySearch();
                }}
              >
                <Search size={17} />
                <input
                  value={repoInput}
                  onChange={(event) => setRepoInput(event.target.value)}
                  aria-label="GitHub repository"
                  placeholder="owner / repository"
                />
                <span className="search-divider" />
                <button type="submit" disabled={loading}>
                  {loading ? <span className="spinner" /> : "Analyze"}
                  <span className="search-shortcut">↵</span>
                </button>
              </form>
              {analysis && (
                <button className="signature-assistant-link" type="button" onClick={() =>
                  document.getElementById("assistant")?.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth" })
                }><Sparkles size={15} /> Ask Pulse</button>
              )}
            </div>
          </div>

          {error && (
            <div className="error-banner" role="alert">
              <CircleHelp size={18} />
              <div>
                <strong>Couldn’t load repository</strong>
                <span>{error}</span>
              </div>
              {error.toLowerCase().includes("rate limit") && (
                <button type="button" onClick={() => setTokenModalOpen(true)}>
                  Add session token
                </button>
              )}
              <button type="button" onClick={() => void loadRepository(repoInput)}>
                Try again
              </button>
            </div>
          )}

          {loading && !analysis ? (
            <div className="loading-panel">
              <div className="spinner large" />
              <strong>Gathering repository signals</strong>
              <span>Fetching activity, issues, contributors, and releases from GitHub…</span>
            </div>
          ) : null}

          {!analysis && !loading && error ? (
            <div className="empty-panel">
              <Github size={32} />
              <strong>Your next repository, in focus.</strong>
              <span>Search for any public GitHub repository to get started.</span>
            </div>
          ) : null}

          {analysis && health && (
            <>
              <div className="repo-header">
                <div className="repo-identity">
                  <Image
                    src={analysis.repository.owner.avatar_url}
                    alt=""
                    width={38}
                    height={38}
                    unoptimized
                    className="repo-avatar"
                  />
                  <div>
                    <div className="repo-name">
                      <a href={analysis.repository.html_url} target="_blank" rel="noreferrer">
                        {analysis.repository.full_name}
                      </a>
                      <span className="public-badge">PUBLIC</span>
                    </div>
                    <p>{analysis.repository.description || "No description provided."}</p>
                  </div>
                </div>
                <div className="repo-meta">
                  <span>
                    <Star size={15} />
                    {formatNumber(analysis.repository.stargazers_count)}
                  </span>
                  <span>
                    <GitFork size={15} />
                    {formatNumber(analysis.repository.forks_count)}
                  </span>
                  <span>
                    <Eye size={15} />
                    {formatNumber(analysis.repository.watchers_count)}
                  </span>
                  <span>
                    <Code2 size={15} />
                    {analysis.repository.language ?? "—"}
                  </span>
                  <span>
                    {analysis.repository.license?.spdx_id ?? analysis.repository.license?.name ?? "No license"}
                  </span>
                  <span className="repo-created">Created {formatDate(analysis.repository.created_at)}</span>
                </div>
              </div>

              {history.length > 0 && (
                <div className="recent-searches" id="history">
                  <History size={13} />
                  <span>RECENT</span>
                  {history.slice(0, 5).map((name) => (
                    <button key={name} type="button" onClick={() => void selectRepository(name)}>
                      {name}
                    </button>
                  ))}
                </div>
              )}

              <HealthOverview health={health} repositoryName={analysis.repository.full_name} />
              <KpiGrid analysis={analysis} />
              <DiagnosticsPanel analysis={analysis} health={health} />
              <ActivityPanel analysis={analysis} period={period} onChangePeriod={changePeriod} />
              <ArchitecturePanel
                repository={analysis.repository.full_name}
                defaultBranch={analysis.repository.default_branch}
              />

              <div className="two-column">
                <IssueHealthPanel analysis={analysis} />
                <ContributorsPanel analysis={analysis} />
              </div>

              <HistoricalResponsivenessPanel
                historyItems={historyItems}
                historyPersistent={historyPersistent}
              />
              <ReleasesPanel analysis={analysis} />

              <ComparePanel
                allCompared={allCompared}
                compareInput={compareInput}
                onChangeCompareInput={setCompareInput}
                compareLoading={compareLoading}
                compareError={compareError}
                copyFeedback={copyFeedback}
                onAddComparison={() => void addComparison()}
                onCopyReportLink={() => void copyReportLink()}
              />

              <RepositoryAssistant
                key={analysis.repository.full_name + analysis.analyzedAt}
                analysis={analysis}
                health={health}
              />

              <section className="methodology" id="settings">
                <div className="methodology-icon">
                  <ShieldCheck size={17} />
                </div>
                <div>
                  <strong>How this score works</strong>
                  <p>
                    Activity 20% · issue responsiveness 20% · issue resolution 15% · contributor activity 15%
                    · release recency 15% · community engagement 15%. Metric coverage is the sum of weights
                    for metrics with available data; unavailable signals are omitted and remaining weights
                    are renormalized. Release recency measures time since the latest published stable
                    release. This is a comparative heuristic, not an official GitHub metric.
                  </p>
                </div>
                <a href="https://docs.github.com/en/rest" target="_blank" rel="noreferrer">
                  API notes ↗
                </a>
              </section>

              <footer className="page-footer">
                <span>
                  <Github size={14} /> Powered by the GitHub REST API
                </span>
                <span>
                  Analyzed{" "}
                  {new Date(analysis.analyzedAt).toLocaleTimeString("en", {
                    hour: "numeric",
                    minute: "2-digit",
                  })}{" "}
                  · Cache {analysis.cache.source} ·{" "}
                  <a href="https://docs.github.com/en/rest" target="_blank" rel="noreferrer">
                    Data methodology
                  </a>
                </span>
              </footer>
            </>
          )}
        </div>
      </main>

      {mobileMenu && (
        <button
          className="mobile-overlay"
          type="button"
          onClick={() => setMobileMenu(false)}
          aria-label="Close navigation"
        />
      )}

      {commandPaletteOpen && (
        <CommandPalette
          onClose={() => setCommandPaletteOpen(false)}
          history={history}
          dark={dark}
          canCompareMore={allCompared.length < 3}
          comparedNames={allCompared.map((item) => item.repository.full_name)}
          onAnalyzeRepo={(repo) => void selectRepository(repo)}
          onCompareRepo={(repo) => void addComparison(repo)}
          onSelectSection={handleSelectSection}
          onToggleTheme={() => setDark((prev) => !prev)}
          onCopyReportLink={() => void copyReportLink()}
          onChangePeriod={changePeriod}
          onOpenTokenModal={() => setTokenModalOpen(true)}
        />
      )}

      {tokenModalOpen && (
        <TokenModal
          onClose={() => setTokenModalOpen(false)}
          onTokenChange={() => window.dispatchEvent(new Event("pulse-token-change"))}
        />
      )}
    </div>
  );
}
