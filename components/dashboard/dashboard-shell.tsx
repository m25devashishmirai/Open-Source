"use client";

import { CircleHelp, Code2, Eye, GitFork, Github, History, Star } from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { usePulse } from "@/components/shared/pulse-provider";
import { RepositorySearch } from "@/components/shared/repository-search";
import { formatDate, formatNumber } from "./formatters";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

interface DashboardShellProps {
  title: string;
  description: string;
  sectionLabel: string;
  children: React.ReactNode;
}

export function DashboardShell({
  title,
  description,
  sectionLabel,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenu, setMobileMenu] = useState(false);
  const searchRef = useRef<HTMLFormElement>(null);

  const {
    dark,
    toggleTheme,
    collapsed,
    toggleCollapsed,
    hasSessionToken,
    openCommandPalette,
    openTokenModal,
    repoInput,
    setRepoInput,
    analysis,
    health,
    loading,
    error,
    history,
    comparison,
    loadRepository,
    selectRepository,
    returnToLanding,
    registerDashboardSearch,
  } = usePulse();

  useEffect(() => {
    registerDashboardSearch(searchRef.current);
    return () => registerDashboardSearch(null);
  }, [registerDashboardSearch]);

  function handleNavigate(route: string) {
    const [targetPath, hash] = route.split("#");
    const params = new URLSearchParams(window.location.search);
    if (!params.get("repo") && analysis) {
      params.set("repo", analysis.repository.full_name);
    }
    const query = params.toString();
    const fullUrl = `${targetPath}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
    router.push(fullUrl);
  }

  return (
    <div className="dashboard-shell">
      <Sidebar
        activePath={pathname}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapsed}
        onNavigate={handleNavigate}
        onReturnHome={returnToLanding}
        comparisonCount={comparison.length}
        mobileMenu={mobileMenu}
        onCloseMobileMenu={() => setMobileMenu(false)}
      />

      <main className="main-area">
        <Topbar
          sectionLabel={sectionLabel}
          dark={dark}
          hasSessionToken={hasSessionToken}
          onToggleTheme={toggleTheme}
          onOpenMobileMenu={() => setMobileMenu(true)}
          onOpenCommandPalette={openCommandPalette}
          onOpenTokenModal={openTokenModal}
        />

        <div className="content">
          <div className="page-heading workspace-heading" id="overview">
            <div>
              <div className="workspace-eyebrow">
                <i aria-hidden="true" /> REPOSITORY INTELLIGENCE
              </div>
              <h2>
                {title.split(" ").slice(0, -1).join(" ")}{" "}
                <span>{title.split(" ").at(-1)}.</span>
              </h2>
              <p>{description}</p>
            </div>
            <RepositorySearch
              ref={searchRef}
              id="dashboard-repo-search"
              value={repoInput}
              onChange={setRepoInput}
              onSubmit={() => void selectRepository(repoInput)}
              placeholder="owner / repository"
              submitLabel="Analyze"
              loading={loading}
            />
          </div>

          {error && (
            <div className="error-banner" role="alert">
              <CircleHelp size={18} />
              <div>
                <strong>Couldn’t load repository</strong>
                <span>{error}</span>
              </div>
              {error.toLowerCase().includes("rate limit") && (
                <button type="button" onClick={openTokenModal}>
                  Add session token
                </button>
              )}
              <button type="button" onClick={() => void loadRepository(repoInput)}>
                Try again
              </button>
            </div>
          )}

          {loading && !analysis ? (
            <div className="pulse-skeleton-grid" aria-busy="true" aria-label="Loading repository">
              <div className="pulse-skeleton-card" style={{ height: 84 }} />
              <div className="pulse-skeleton-card" style={{ height: 240 }} />
              <div className="pulse-skeleton-card" style={{ height: 180 }} />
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
            <div className="workspace-reveal">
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

              {children}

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
                  · Cache {analysis.cache.source}
                </span>
              </footer>
            </div>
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
    </div>
  );
}
