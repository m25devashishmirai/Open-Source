"use client";

import { CircleHelp, Code2, Eye, GitFork, Github, Star } from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePulse } from "@/components/shared/pulse-provider";
import { RepositorySearch } from "@/components/shared/repository-search";
import { formatDate, formatNumber } from "./formatters";
import { Sidebar } from "./sidebar";
import { Topbar, type GitHubConnectionState } from "./topbar";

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
    rateLimitInfo,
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

  const titleWords = title.split(" ");
  const titleLead = titleWords.slice(0, -1).join(" ");
  const titleAccent = titleWords.at(-1) ?? title;

  const isOnline = useSyncExternalStore(
    (cb) => {
      if (typeof window === "undefined") return () => undefined;
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => (typeof navigator === "undefined" ? true : navigator.onLine),
    () => true,
  );

  const connectionState: GitHubConnectionState = !isOnline
    ? "offline"
    : loading
      ? "checking"
      : error
        ? error.toLowerCase().includes("rate limit")
          ? "rate_limited"
          : error.toLowerCase().includes("token") || error.toLowerCase().includes("401")
            ? "auth_required"
            : "failed"
        : analysis?.cache.source && analysis.cache.source !== "fresh"
          ? "cached"
          : "connected";

  const rateLimitSummary = rateLimitInfo
    ? [
        hasSessionToken ? "Session token" : "Anonymous GitHub API",
        rateLimitInfo.remaining !== null && rateLimitInfo.limit !== null
          ? `${rateLimitInfo.remaining}/${rateLimitInfo.limit} remaining`
          : null,
        rateLimitInfo.resetAt
          ? `resets ${new Date(rateLimitInfo.resetAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
          : null,
        analysis?.cache.source === "memory" ? "cached report active" : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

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
          connectionState={connectionState}
          connectionDetail={error || rateLimitSummary}
          onRetryConnection={() => void loadRepository(repoInput)}
          onToggleTheme={toggleTheme}
          onOpenMobileMenu={() => setMobileMenu(true)}
          onOpenCommandPalette={openCommandPalette}
          onOpenTokenModal={openTokenModal}
        />

        <div className="content">
          <div className="page-heading workspace-heading" id="overview">
            <div>
              <h2>
                {titleLead ? `${titleLead} ` : ""}
                <span>{titleAccent}.</span>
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
              recentRepos={history}
              onSelectRecent={(repo) => void selectRepository(repo)}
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
                    width={48}
                    height={48}
                    unoptimized
                    className="repo-avatar"
                  />
                  <div>
                    <div className="repo-name">
                      <a href={analysis.repository.html_url} target="_blank" rel="noreferrer">
                        {analysis.repository.full_name}
                      </a>
                      <span className="public-badge">Public</span>
                    </div>
                    <p>{analysis.repository.description || "No description provided."}</p>
                  </div>
                </div>
                <div className="repo-meta">
                  <span title="Stars">
                    <Star size={15} />
                    {formatNumber(analysis.repository.stargazers_count)}
                  </span>
                  <span title="Forks">
                    <GitFork size={15} />
                    {formatNumber(analysis.repository.forks_count)}
                  </span>
                  {typeof analysis.repository.subscribers_count === "number" && (
                    <span title="Watchers (subscribers)">
                      <Eye size={15} />
                      {formatNumber(analysis.repository.subscribers_count)}
                    </span>
                  )}
                  <span title="Primary language">
                    <Code2 size={15} />
                    {analysis.repository.language ?? "—"}
                  </span>
                  <span title="License">
                    {analysis.repository.license?.spdx_id ?? analysis.repository.license?.name ?? "No license"}
                  </span>
                  <span className="repo-created">Created {formatDate(analysis.repository.created_at)}</span>
                </div>
              </div>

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
