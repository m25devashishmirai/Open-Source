"use client";

import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Filter,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePulse } from "@/components/shared/pulse-provider";
import type {
  IssueCountsSummary,
  IssueDetail,
  IssueLabel,
  IssueListResponse,
  IssueSummary,
} from "@/types";
import { formatDate, formatNumber, getSessionGitHubToken } from "./formatters";
import { IssueDetailDrawer, labelContrastColors } from "./issue-detail-drawer";

const QUICK_LABELS = ["bug", "enhancement", "documentation", "good first issue", "help wanted"];

function relativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(iso);
}

type SortOption = "newest" | "oldest" | "updated_desc" | "updated_asc" | "comments_desc";

function sortOptionToParams(option: SortOption): {
  sort: "created" | "updated" | "comments";
  direction: "desc" | "asc";
} {
  switch (option) {
    case "oldest":
      return { sort: "created", direction: "asc" };
    case "updated_desc":
      return { sort: "updated", direction: "desc" };
    case "updated_asc":
      return { sort: "updated", direction: "asc" };
    case "comments_desc":
      return { sort: "comments", direction: "desc" };
    default:
      return { sort: "created", direction: "desc" };
  }
}

export function IssuesExplorer({ repository }: { repository: string }) {
  const { openAssistantWithIssue } = usePulse();
  const searchParams = useSearchParams();

  // Read initial filter & drawer state from URL query params
  const [stateFilter, setStateFilter] = useState<"open" | "closed" | "all">(() => {
    if (typeof window === "undefined") return "open";
    const s = new URLSearchParams(window.location.search).get("state");
    return s === "closed" || s === "all" ? s : "open";
  });
  const [sortOption, setSortOption] = useState<SortOption>(() => {
    if (typeof window === "undefined") return "newest";
    const s = new URLSearchParams(window.location.search).get("sortBy");
    return s === "oldest" || s === "updated_desc" || s === "updated_asc" || s === "comments_desc"
      ? s
      : "newest";
  });
  const [perPage, setPerPage] = useState<25 | 50 | 100>(() => {
    if (typeof window === "undefined") return 25;
    const p = Number(new URLSearchParams(window.location.search).get("perPage"));
    return p === 50 || p === 100 ? p : 25;
  });
  const [page, setPage] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    const p = Number(new URLSearchParams(window.location.search).get("page"));
    return Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
  });
  const [searchInput, setSearchInput] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("q") ?? "";
  });
  const [debouncedQ, setDebouncedQ] = useState<string>(searchInput);
  const [selectedLabels, setSelectedLabels] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    const raw = new URLSearchParams(window.location.search).get("labels");
    return raw ? raw.split(",").map((l) => l.trim()).filter(Boolean) : [];
  });
  const [assignment, setAssignment] = useState<"all" | "assigned" | "unassigned">(() => {
    if (typeof window === "undefined") return "all";
    const a = new URLSearchParams(window.location.search).get("assignment");
    return a === "assigned" || a === "unassigned" ? a : "all";
  });
  const [authorFilter, setAuthorFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [createdAfter, setCreatedAfter] = useState("");
  const [updatedAfter, setUpdatedAfter] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [activeIssueNumber, setActiveIssueNumber] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const num = Number(new URLSearchParams(window.location.search).get("issue"));
    return Number.isFinite(num) && num >= 1 ? Math.floor(num) : null;
  });
  const [cursor, setCursor] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    return new URLSearchParams(window.location.search).get("cursor") || undefined;
  });
  const [cursorHistory, setCursorHistory] = useState<(string | undefined)[]>([]);

  const [counts, setCounts] = useState<IssueCountsSummary | null>(null);
  const [countsLoading, setCountsLoading] = useState(false);
  const [repoLabels, setRepoLabels] = useState<IssueLabel[]>([]);
  const [listData, setListData] = useState<IssueListResponse | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  const triggerRowRef = useRef<HTMLButtonElement | null>(null);

  const resetPagination = useCallback(() => {
    setPage(1);
    setCursor(undefined);
    setCursorHistory([]);
  }, []);

  // Debounce text search by 350ms and reset pagination when query changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ((prev) => {
        if (prev !== searchInput.trim()) resetPagination();
        return searchInput.trim();
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [resetPagination, searchInput]);

  // Sync filters & selected issue into URL query params without losing repo/tab
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("repo", repository);
    if (stateFilter !== "open") url.searchParams.set("state", stateFilter);
    else url.searchParams.delete("state");
    if (sortOption !== "newest") url.searchParams.set("sortBy", sortOption);
    else url.searchParams.delete("sortBy");
    if (perPage !== 25) url.searchParams.set("perPage", String(perPage));
    else url.searchParams.delete("perPage");
    if (page > 1) url.searchParams.set("page", String(page));
    else url.searchParams.delete("page");
    if (cursor) url.searchParams.set("cursor", cursor);
    else url.searchParams.delete("cursor");
    if (debouncedQ) url.searchParams.set("q", debouncedQ);
    else url.searchParams.delete("q");
    if (selectedLabels.length > 0) url.searchParams.set("labels", selectedLabels.join(","));
    else url.searchParams.delete("labels");
    if (assignment !== "all") url.searchParams.set("assignment", assignment);
    else url.searchParams.delete("assignment");
    if (activeIssueNumber) url.searchParams.set("issue", String(activeIssueNumber));
    else url.searchParams.delete("issue");
    window.history.replaceState(null, "", url.toString());
  }, [
    activeIssueNumber,
    assignment,
    cursor,
    debouncedQ,
    page,
    perPage,
    repository,
    selectedLabels,
    sortOption,
    stateFilter,
  ]);

  // Sync activeIssueNumber when Next.js <Link> navigates to ?issue=...
  const urlIssueParam = searchParams.get("issue");
  useEffect(() => {
    const num = Number(urlIssueParam);
    const parsed = Number.isFinite(num) && num >= 1 ? Math.floor(num) : null;
    queueMicrotask(() => {
      setActiveIssueNumber((prev) => (prev === parsed ? prev : parsed));
    });
  }, [urlIssueParam]);

  // Support Browser Back / Forward for issue detail drawer and filter URLs
  useEffect(() => {
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search);
      const num = Number(sp.get("issue"));
      setActiveIssueNumber(Number.isFinite(num) && num >= 1 ? Math.floor(num) : null);
      setCursor(sp.get("cursor") || undefined);
      const p = Number(sp.get("page"));
      setPage(Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Reset filters/drawer when repository changes
  const prevRepoRef = useRef(repository);
  useEffect(() => {
    if (prevRepoRef.current.toLowerCase() !== repository.toLowerCase()) {
      prevRepoRef.current = repository;
      resetPagination();
      setActiveIssueNumber(null);
      setRepoLabels([]);
    }
  }, [repository, resetPagination]);

  // Load summary counts and repository labels
  useEffect(() => {
    const controller = new AbortController();
    const token = getSessionGitHubToken();
    const headers = token ? { "x-github-token": token } : undefined;
    const refreshParam = refreshTick > 0 ? "&refresh=1" : "";

    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setCountsLoading(true);
      fetch(`/api/issues/counts?repo=${encodeURIComponent(repository)}${refreshParam}`, {
        headers,
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: IssueCountsSummary | null) => {
          if (!controller.signal.aborted && data) setCounts(data);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) setCountsLoading(false);
        });

      fetch(`/api/issues/labels?repo=${encodeURIComponent(repository)}${refreshParam}`, {
        headers,
        signal: controller.signal,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { items?: IssueLabel[] } | null) => {
          if (!controller.signal.aborted && data?.items) setRepoLabels(data.items);
        })
        .catch(() => undefined);
    });

    return () => controller.abort();
  }, [repository, refreshTick]);

  // Load paginated issues list
  useEffect(() => {
    const controller = new AbortController();
    const token = getSessionGitHubToken();
    const headers = token ? { "x-github-token": token } : undefined;
    const { sort, direction } = sortOptionToParams(sortOption);

    const qs = new URLSearchParams({
      repo: repository,
      state: stateFilter,
      sort,
      direction,
      page: String(page),
      perPage: String(perPage),
      assignment,
    });
    if (cursor) qs.set("cursor", cursor);
    if (debouncedQ) qs.set("q", debouncedQ);
    if (selectedLabels.length > 0) qs.set("labels", selectedLabels.join(","));
    if (authorFilter.trim()) qs.set("author", authorFilter.trim());
    if (assigneeFilter.trim()) qs.set("assignee", assigneeFilter.trim());
    if (createdAfter) qs.set("created", createdAfter);
    if (updatedAfter) qs.set("updated", updatedAfter);
    if (refreshTick > 0) qs.set("refresh", "1");

    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setListLoading(true);
      setListError("");
      fetch(`/api/issues?${qs.toString()}`, { headers, signal: controller.signal })
        .then(async (res) => {
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Could not load repository issues.");
          return json as IssueListResponse;
        })
        .then((data) => {
          if (!controller.signal.aborted) {
            setListData(data);
            setListLoading(false);
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setListError(err instanceof Error ? err.message : "Could not load repository issues.");
          setListLoading(false);
        });
    });

    return () => controller.abort();
  }, [
    assigneeFilter,
    assignment,
    authorFilter,
    createdAfter,
    cursor,
    debouncedQ,
    page,
    perPage,
    refreshTick,
    repository,
    selectedLabels,
    sortOption,
    stateFilter,
    updatedAfter,
  ]);

  const toggleLabel = useCallback(
    (label: string) => {
      resetPagination();
      setSelectedLabels((prev) =>
        prev.some((l) => l.toLowerCase() === label.toLowerCase())
          ? prev.filter((l) => l.toLowerCase() !== label.toLowerCase())
          : [...prev, label],
      );
    },
    [resetPagination],
  );

  const clearAllFilters = useCallback(() => {
    setStateFilter("open");
    setSortOption("newest");
    setSearchInput("");
    setDebouncedQ("");
    setSelectedLabels([]);
    setAssignment("all");
    setAuthorFilter("");
    setAssigneeFilter("");
    setCreatedAfter("");
    setUpdatedAfter("");
    resetPagination();
  }, [resetPagination]);

  const hasActiveFilters =
    stateFilter !== "open" ||
    sortOption !== "newest" ||
    Boolean(debouncedQ) ||
    selectedLabels.length > 0 ||
    assignment !== "all" ||
    Boolean(authorFilter.trim()) ||
    Boolean(assigneeFilter.trim()) ||
    Boolean(createdAfter) ||
    Boolean(updatedAfter);

  const labelOptions = useMemo(() => {
    const names = new Set<string>(QUICK_LABELS);
    for (const l of repoLabels) names.add(l.name);
    return [...names];
  }, [repoLabels]);

  const handleCloseDrawer = useCallback(() => {
    setActiveIssueNumber(null);
    window.requestAnimationFrame(() => triggerRowRef.current?.focus());
  }, []);

  const handleAskIssueAi = useCallback(
    (issue: IssueDetail | IssueSummary, prompt?: string) => {
      void openAssistantWithIssue(issue, prompt);
    },
    [openAssistantWithIssue],
  );

  const summaryCards = [
    {
      label: "Open issues",
      value: counts?.openCount ?? null,
      sub: "Excludes pull requests",
      active: stateFilter === "open" && selectedLabels.length === 0,
      onClick: () => {
        setStateFilter("open");
        setSelectedLabels([]);
        resetPagination();
      },
    },
    {
      label: "Closed issues",
      value: counts?.closedCount ?? null,
      sub: "Historical closed issues",
      active: stateFilter === "closed" && selectedLabels.length === 0,
      onClick: () => {
        setStateFilter("closed");
        setSelectedLabels([]);
        resetPagination();
      },
    },
    {
      label: "Good first issues",
      value: counts?.goodFirstIssueCount ?? null,
      sub: "Open · good first issue",
      active:
        stateFilter === "open" &&
        selectedLabels.some((l) => l.toLowerCase() === "good first issue"),
      onClick: () => {
        setStateFilter("open");
        setSelectedLabels(["good first issue"]);
        resetPagination();
      },
    },
    {
      label: "Help wanted",
      value: counts?.helpWantedCount ?? null,
      sub: "Open · help wanted",
      active:
        stateFilter === "open" &&
        selectedLabels.some((l) => l.toLowerCase() === "help wanted"),
      onClick: () => {
        setStateFilter("open");
        setSelectedLabels(["help wanted"]);
        resetPagination();
      },
    },
  ];

  return (
    <div className="issues-explorer">
      {/* 4 Summary Metric Cards */}
      <div className="issue-summary-grid" role="group" aria-label="Issue summary counts">
        {summaryCards.map((card) => (
          <button
            key={card.label}
            type="button"
            className={`issue-summary-card ${card.active ? "active" : ""}`}
            onClick={card.onClick}
          >
            <span className="issue-summary-label">{card.label}</span>
            <strong className="issue-summary-value">
              {countsLoading && counts === null
                ? "…"
                : card.value === null
                  ? "Unavailable"
                  : formatNumber(card.value)}
            </strong>
            <span className="issue-summary-sub">{card.sub}</span>
          </button>
        ))}
      </div>

      {/* Search & Filter Toolbar */}
      <div className="panel issue-toolbar-panel">
        <div className="issue-search-row">
          <div className="issue-search-input-wrap">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search issues by title, description or #number"
              aria-label="Search issues by title, description or #number"
            />
            {searchInput && (
              <button
                type="button"
                className="issue-clear-input"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQ("");
                  resetPagination();
                }}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="issue-toolbar-controls">
            <div className="issue-state-tabs" role="group" aria-label="Issue state filter">
              {(["open", "closed", "all"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={stateFilter === s ? "active" : ""}
                  onClick={() => {
                    setStateFilter(s);
                    resetPagination();
                  }}
                >
                  {s === "open" ? "Open" : s === "closed" ? "Closed" : "All"}
                </button>
              ))}
            </div>

            <select
              aria-label="Sort issues"
              value={sortOption}
              onChange={(e) => {
                setSortOption(e.target.value as SortOption);
                resetPagination();
              }}
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="updated_desc">Recently updated</option>
              <option value="updated_asc">Least recently updated</option>
              <option value="comments_desc">Most commented</option>
            </select>

            <select
              aria-label="Issues per page"
              value={perPage}
              onChange={(e) => {
                setPerPage(Number(e.target.value) as 25 | 50 | 100);
                resetPagination();
              }}
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>

            <button
              type="button"
              className={`issue-filter-toggle ${showAdvanced ? "active" : ""}`}
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
            >
              <Filter size={14} />
              Filters
            </button>

            <button
              type="button"
              className="issue-refresh-btn"
              onClick={() => setRefreshTick((t) => t + 1)}
              title="Refresh issues from GitHub"
              aria-label="Refresh issues"
            >
              <RefreshCw size={14} className={listLoading ? "spin" : ""} />
            </button>
          </div>
        </div>

        {/* Quick Label & Assignment Chips */}
        <div className="issue-quick-filters">
          <div className="issue-quick-labels">
            {QUICK_LABELS.map((label) => {
              const active = selectedLabels.some((l) => l.toLowerCase() === label);
              return (
                <button
                  key={label}
                  type="button"
                  className={`issue-filter-chip ${active ? "active" : ""}`}
                  onClick={() => toggleLabel(label)}
                >
                  {label}
                </button>
              );
            })}
            <select
              aria-label="Add label filter"
              value=""
              onChange={(e) => {
                if (e.target.value) toggleLabel(e.target.value);
              }}
            >
              <option value="">+ Label</option>
              {labelOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="issue-assignment-pills" role="group" aria-label="Assignment filter">
            {(["all", "unassigned", "assigned"] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={assignment === a ? "active" : ""}
                onClick={() => {
                  setAssignment(a);
                  resetPagination();
                }}
              >
                {a === "all" ? "All assignees" : a === "unassigned" ? "Unassigned" : "Assigned"}
              </button>
            ))}
          </div>
        </div>

        {showAdvanced && (
          <div className="issue-advanced-row">
            <label>
              <span>Author</span>
              <input
                type="text"
                placeholder="e.g. gaearon"
                value={authorFilter}
                onChange={(e) => {
                  setAuthorFilter(e.target.value);
                  resetPagination();
                }}
              />
            </label>
            <label>
              <span>Assignee</span>
              <input
                type="text"
                placeholder="e.g. timneutkens"
                value={assigneeFilter}
                onChange={(e) => {
                  setAssigneeFilter(e.target.value);
                  resetPagination();
                }}
              />
            </label>
            <label>
              <span>Created after</span>
              <input
                type="date"
                value={createdAfter}
                onChange={(e) => {
                  setCreatedAfter(e.target.value);
                  resetPagination();
                }}
              />
            </label>
            <label>
              <span>Updated after</span>
              <input
                type="date"
                value={updatedAfter}
                onChange={(e) => {
                  setUpdatedAfter(e.target.value);
                  resetPagination();
                }}
              />
            </label>
          </div>
        )}

        {hasActiveFilters && (
          <div className="issue-active-chips">
            {selectedLabels.map((label) => (
              <button
                key={label}
                type="button"
                className="issue-active-chip"
                onClick={() => toggleLabel(label)}
              >
                label:{label} <X size={12} />
              </button>
            ))}
            <button type="button" className="issue-clear-all-btn" onClick={clearAllFilters}>
              Clear filters
            </button>
          </div>
        )}
      </div>

      {/* Issue List / States */}
      <div className="panel issue-list-panel">
        {listData?.searchLimited && (
          <div className="issue-search-notice" role="status">
            GitHub Search returns up to 1,000 matching issues. Narrow your query or date range for deeper results.
          </div>
        )}

        {listLoading && (
          <div className="issue-skeleton-list" aria-busy="true" aria-label="Loading issues">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="issue-skeleton-row">
                <div className="skeleton-line lg" />
                <div className="skeleton-line md" />
              </div>
            ))}
          </div>
        )}

        {!listLoading && listError && (
          <div className="issue-empty-card" role="alert">
            <p>{listError}</p>
            <button
              type="button"
              className="issue-clear-all-btn"
              onClick={() => setRefreshTick((t) => t + 1)}
            >
              Retry
            </button>
          </div>
        )}

        {!listLoading && !listError && listData && !listData.issuesEnabled && (
          <div className="issue-empty-card">
            <p>Issues are disabled for {repository}.</p>
          </div>
        )}

        {!listLoading && !listError && listData && listData.issuesEnabled && listData.items.length === 0 && (
          <div className="issue-empty-card">
            {listData.continuationAvailable && listData.nextCursor ? (
              <>
                <p>Scanned a batch of pull requests without reaching matching issues yet.</p>
                <button
                  type="button"
                  className="issue-clear-all-btn"
                  onClick={() => {
                    setCursorHistory((prev) => [...prev, cursor]);
                    setCursor(listData.nextCursor ?? undefined);
                    setPage((p) => p + 1);
                  }}
                >
                  Continue loading issues
                </button>
              </>
            ) : (
              <>
                <p>
                  {hasActiveFilters
                    ? "No issues matched your current search or filters."
                    : stateFilter === "open"
                      ? `No open issues found in ${repository}.`
                      : `No issues found in ${repository}.`}
                </p>
                {hasActiveFilters && (
                  <button type="button" className="issue-clear-all-btn" onClick={clearAllFilters}>
                    Clear filters
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {!listLoading && !listError && listData && listData.items.length > 0 && (
          <div className="issue-rows" role="list">
            {listData.items.map((issue) => (
              <article key={issue.number} className="issue-row" role="listitem">
                <div className="issue-row-main">
                  <span
                    className={`issue-status-icon ${issue.state}`}
                    aria-label={issue.state === "open" ? "Open issue" : "Closed issue"}
                  >
                    {issue.state === "open" ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
                  </span>

                  <div className="issue-row-content">
                    <div className="issue-row-title-line">
                      <button
                        type="button"
                        className="issue-row-title-btn"
                        onClick={(e) => {
                          triggerRowRef.current = e.currentTarget;
                          setActiveIssueNumber(issue.number);
                        }}
                      >
                        {issue.title}
                      </button>
                      <span className="issue-number-mono">#{issue.number}</span>
                    </div>

                    {issue.labels.length > 0 && (
                      <div className="issue-row-labels">
                        {issue.labels.slice(0, 5).map((label) => {
                          const colors = labelContrastColors(label.color);
                          return (
                            <button
                              key={label.name}
                              type="button"
                              className="issue-label-pill"
                              style={{
                                background: colors.bg,
                                color: colors.fg,
                                borderColor: colors.border,
                              }}
                              onClick={() => toggleLabel(label.name)}
                            >
                              {label.name}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="issue-row-meta">
                      {issue.author && (
                        <span className="issue-user-chip">
                          <Image
                            src={issue.author.avatarUrl}
                            alt={issue.author.login}
                            width={16}
                            height={16}
                            className="issue-avatar"
                          />
                          <span>@{issue.author.login}</span>
                        </span>
                      )}
                      <span>opened {relativeDate(issue.createdAt)}</span>
                      <span>updated {relativeDate(issue.updatedAt)}</span>
                      <span className="issue-comment-count">
                        <MessageSquare size={13} />
                        {issue.commentsCount}
                      </span>
                      {issue.assignees.length > 0 && (
                        <span className="issue-assignee-avatars" title={`Assigned to ${issue.assignees.map((a) => `@${a.login}`).join(", ")}`}>
                          {issue.assignees.slice(0, 3).map((a) => (
                            <Image
                              key={a.login}
                              src={a.avatarUrl}
                              alt={a.login}
                              width={18}
                              height={18}
                              className="issue-avatar"
                            />
                          ))}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="issue-row-actions">
                  <button
                    type="button"
                    className="issue-row-action-btn ai"
                    onClick={() => handleAskIssueAi(issue)}
                    title={`Ask Pulse AI about #${issue.number}`}
                  >
                    <Sparkles size={14} />
                    <span>Ask AI</span>
                  </button>
                  <a
                    href={issue.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="issue-row-action-btn"
                    title={`Open #${issue.number} on GitHub`}
                    aria-label={`Open #${issue.number} on GitHub`}
                  >
                    <ExternalLink size={14} />
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Pagination */}
        {listData && (listData.hasPrevPage || listData.hasNextPage || listData.totalCount !== null) && (
          <div className="issue-pagination">
            <span className="issue-pagination-info">
              Page {listData.page}
              {listData.totalCount !== null ? ` · ${formatNumber(listData.totalCount)} matching issues` : ""}
            </span>
            <div className="issue-pagination-btns">
              <button
                type="button"
                disabled={(!listData.hasPrevPage && cursorHistory.length === 0 && page <= 1) || listLoading}
                onClick={() => {
                  if (cursorHistory.length > 0) {
                    const prev = cursorHistory[cursorHistory.length - 1];
                    setCursorHistory((h) => h.slice(0, -1));
                    setCursor(prev);
                    setPage((p) => Math.max(1, p - 1));
                  } else if (listData.prevCursor) {
                    setCursor(listData.prevCursor);
                    setPage((p) => Math.max(1, p - 1));
                  } else {
                    setCursor(undefined);
                    setPage((p) => Math.max(1, p - 1));
                  }
                }}
              >
                <ChevronLeft size={15} />
                Previous
              </button>
              <button
                type="button"
                disabled={!listData.hasNextPage || listLoading}
                onClick={() => {
                  if (listData.nextCursor) {
                    setCursorHistory((h) => [...h, cursor]);
                    setCursor(listData.nextCursor);
                  }
                  setPage((p) => p + 1);
                }}
              >
                Next
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        )}
      </div>

      <IssueDetailDrawer
        repository={repository}
        issueNumber={activeIssueNumber}
        onClose={handleCloseDrawer}
        onAskAi={handleAskIssueAi}
      />
    </div>
  );
}
