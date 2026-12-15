"use client";

import {
  AlertCircle,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  ExternalLink,
  GitPullRequest,
  Link2,
  MessageSquare,
  Sparkles,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SafeMarkdown } from "@/components/shared/safe-markdown";
import type { IssueComment, IssueCommentsResponse, IssueDetail } from "@/types";
import { formatDate, getSessionGitHubToken } from "./formatters";

export function labelContrastColors(hexRaw: string): { bg: string; fg: string; border: string } {
  const clean = hexRaw.replace(/^#/, "");
  const hex = clean.length === 3 ? clean.replace(/(.)/g, "$1$1") : clean.padEnd(6, "0").slice(0, 6);
  const r = parseInt(hex.slice(0, 2), 16) || 112;
  const g = parseInt(hex.slice(2, 4), 16) || 87;
  const b = parseInt(hex.slice(4, 6), 16) || 245;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return {
    bg: `rgba(${r}, ${g}, ${b}, 0.16)`,
    fg: luminance > 0.62 ? `rgb(${Math.max(0, r - 80)}, ${Math.max(0, g - 80)}, ${Math.max(0, b - 80)})` : `rgb(${Math.min(255, r + 55)}, ${Math.min(255, g + 55)}, ${Math.min(255, b + 55)})`,
    border: `rgba(${r}, ${g}, ${b}, 0.38)`,
  };
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(iso);
}

interface IssueDetailDrawerProps {
  repository: string;
  issueNumber: number | null;
  onClose: () => void;
  onAskAi: (issue: IssueDetail, prompt?: string) => void;
}

const PRIMARY_SOLVER_ACTION = {
  label: "Generate fix",
  prompt: "Analyze this issue, inspect the relevant source files, and propose a minimal fix with a regression test.",
};

const SECONDARY_SOLVER_ACTIONS = [
  { label: "Explain issue", prompt: "Explain this issue clearly in simple language, including expected vs actual behavior." },
  { label: "Guide me", prompt: "Guide me step by step on how to reproduce, implement, and test a fix for this issue." },
  { label: "Find relevant files", prompt: "Which files in the repository are relevant to this issue and where should I make changes?" },
  { label: "Generate tests", prompt: "Write a regression test for this issue and explain how to run it." },
] as const;

const OVERFLOW_SOLVER_ACTIONS = [
  { label: "Summarize discussion", prompt: "Summarize the discussion on this issue, distinguishing maintainer statements from contributor comments." },
  { label: "Assess difficulty", prompt: "Assess the estimated difficulty and required skills to work on this issue, and check if anyone is already working on it." },
  { label: "Should I contribute?", prompt: "Should I work on this issue? Give a clear Yes/No/Conditional verdict with evidence." },
  { label: "Draft comment", prompt: "Draft a concise, polite GitHub comment asking to work on this issue." },
  { label: "Prepare PR", prompt: "Prepare a pull request title, summary, and verification checklist for fixing this issue." },
] as const;

export function IssueDetailDrawer({
  repository,
  issueNumber,
  onClose,
  onAskAi,
}: IssueDetailDrawerProps) {
  const [detail, setDetail] = useState<IssueDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [comments, setComments] = useState<IssueComment[]>([]);
  const [commentsPage, setCommentsPage] = useState(1);
  const [commentsHasNext, setCommentsHasNext] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);

  const loadDetailAndInitialComments = useCallback(
    async (signal: AbortSignal) => {
      if (!issueNumber) return;
      setLoading(true);
      setError("");
      setDetail(null);
      setComments([]);
      setCommentsPage(1);
      setCommentsHasNext(false);

      const token = getSessionGitHubToken();
      const headers = token ? { "x-github-token": token } : undefined;
      try {
        const detailRes = await fetch(
          `/api/issues/detail?repo=${encodeURIComponent(repository)}&number=${issueNumber}`,
          { headers, signal },
        );
        const detailJson = await detailRes.json();
        if (!detailRes.ok) {
          throw new Error(detailJson.error || `Could not load issue #${issueNumber}.`);
        }
        const loaded = detailJson as IssueDetail;
        setDetail(loaded);
        setLoading(false);

        if (loaded.commentsCount > 0) {
          setCommentsLoading(true);
          const commentsRes = await fetch(
            `/api/issues/comments?repo=${encodeURIComponent(repository)}&number=${issueNumber}&page=1&perPage=30&total=${loaded.commentsCount}`,
            { headers, signal },
          );
          if (commentsRes.ok) {
            const cJson = (await commentsRes.json()) as IssueCommentsResponse;
            setComments(cJson.items);
            setCommentsHasNext(cJson.hasNextPage);
            setCommentsPage(1);
          }
          setCommentsLoading(false);
        }
      } catch (err) {
        if (signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load issue details.");
        setLoading(false);
        setCommentsLoading(false);
      }
    },
    [issueNumber, repository],
  );

  useEffect(() => {
    if (!issueNumber) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void loadDetailAndInitialComments(controller.signal);
      }
    });
    return () => controller.abort();
  }, [issueNumber, loadDetailAndInitialComments]);

  useEffect(() => {
    if (!issueNumber) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [issueNumber, onClose]);

  const loadMoreComments = async () => {
    if (!detail || commentsLoading || !commentsHasNext) return;
    const nextPage = commentsPage + 1;
    setCommentsLoading(true);
    try {
      const token = getSessionGitHubToken();
      const res = await fetch(
        `/api/issues/comments?repo=${encodeURIComponent(repository)}&number=${detail.number}&page=${nextPage}&perPage=30&total=${detail.commentsCount}`,
        { headers: token ? { "x-github-token": token } : undefined },
      );
      if (res.ok) {
        const json = (await res.json()) as IssueCommentsResponse;
        setComments((prev) => [...prev, ...json.items]);
        setCommentsHasNext(json.hasNextPage);
        setCommentsPage(nextPage);
      }
    } finally {
      setCommentsLoading(false);
    }
  };

  if (!issueNumber || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="issue-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="issue-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={detail ? `Issue #${detail.number}: ${detail.title}` : `Issue #${issueNumber}`}
      >
        <div className="issue-drawer-head">
          <div className="issue-drawer-head-meta">
            <span className="issue-number-mono">#{issueNumber}</span>
            {detail && (
              <span className={`issue-state-pill ${detail.state}`}>
                {detail.state === "open" ? <AlertCircle size={13} /> : <CheckCircle2 size={13} />}
                {detail.state === "open" ? "Open" : "Closed"}
              </span>
            )}
          </div>
          <div className="issue-drawer-head-actions">
            {detail && (
              <>
                <button
                  type="button"
                  className="issue-drawer-btn"
                  onClick={() => {
                    const url = new URL(window.location.href);
                    url.searchParams.set("repo", repository);
                    url.searchParams.set("issue", String(detail.number));
                    void navigator.clipboard.writeText(url.toString());
                    setCopiedLink(true);
                    window.setTimeout(() => setCopiedLink(false), 2000);
                  }}
                  title="Copy shareable Pulse issue link"
                >
                  {copiedLink ? <Check size={14} /> : <Link2 size={14} />}
                  {copiedLink ? "Copied" : "Copy link"}
                </button>
                <a
                  href={detail.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="issue-drawer-btn"
                  title="Open issue on GitHub"
                >
                  <ExternalLink size={14} />
                  GitHub
                </a>
                <Link
                  href={`/dashboard/architecture?repo=${encodeURIComponent(repository)}&issue=${detail.number}&title=${encodeURIComponent(detail.title.slice(0, 120))}&files=${encodeURIComponent(
                    Array.from(
                      new Set(
                        (`${detail.title}\n${detail.body}`).match(/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+\.[a-zA-Z0-9]+/g) ?? [],
                      ),
                    )
                      .slice(0, 6)
                      .join(","),
                  )}`}
                  className="issue-drawer-btn"
                  title="Locate affected components in Architecture Explorer"
                  onClick={() => onClose()}
                >
                  <Compass size={14} />
                  Locate in architecture
                </Link>
                <button
                  type="button"
                  className="issue-drawer-btn primary"
                  onClick={() => {
                    onClose();
                    onAskAi(detail);
                  }}
                >
                  <Sparkles size={14} />
                  Ask Pulse AI
                </button>
              </>
            )}
            <button
              type="button"
              className="issue-drawer-close"
              onClick={onClose}
              aria-label="Close issue details"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="issue-drawer-body">
          {loading && (
            <div className="issue-drawer-skeleton" aria-busy="true">
              <div className="skeleton-line lg" />
              <div className="skeleton-line md" />
              <div className="skeleton-block" />
            </div>
          )}

          {error && (
            <div className="issue-empty-card" role="alert">
              <p>{error}</p>
            </div>
          )}

          {detail && (
            <>
              <h2 className="issue-drawer-title">{detail.title}</h2>

              <div className="issue-drawer-author-row">
                {detail.author && (
                  <span className="issue-user-chip">
                    <Image
                      src={detail.author.avatarUrl}
                      alt={detail.author.login}
                      width={20}
                      height={20}
                      className="issue-avatar"
                    />
                    <strong>@{detail.author.login}</strong>
                  </span>
                )}
                <span>opened {relativeTime(detail.createdAt)}</span>
                <span>updated {relativeTime(detail.updatedAt)}</span>
                {detail.milestone && (
                  <span className="issue-milestone-pill">Milestone: {detail.milestone.title}</span>
                )}
              </div>

              {(detail.labels.length > 0 || detail.assignees.length > 0) && (
                <div className="issue-drawer-tags">
                  {detail.labels.map((label) => {
                    const colors = labelContrastColors(label.color);
                    return (
                      <span
                        key={label.name}
                        className="issue-label-pill"
                        style={{
                          background: colors.bg,
                          color: colors.fg,
                          borderColor: colors.border,
                        }}
                      >
                        {label.name}
                      </span>
                    );
                  })}
                  {detail.assignees.map((assignee) => (
                    <span key={assignee.login} className="issue-assignee-chip">
                      <Image
                        src={assignee.avatarUrl}
                        alt={assignee.login}
                        width={18}
                        height={18}
                        className="issue-avatar"
                      />
                      Assigned to @{assignee.login}
                    </span>
                  ))}
                </div>
              )}

              {detail.linkedPulls.length > 0 && (
                <div className="issue-linked-prs">
                  <span className="issue-section-caption">
                    <GitPullRequest size={14} /> Linked pull requests
                  </span>
                  <div className="issue-linked-pr-list">
                    {detail.linkedPulls.map((pr) => (
                      <a
                        key={pr.number}
                        href={pr.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="issue-linked-pr-chip"
                      >
                        <span className="issue-number-mono">#{pr.number}</span>
                        <span>{pr.title}</span>
                        <span className={`issue-pr-state ${pr.merged ? "merged" : pr.state}`}>
                          {pr.merged ? "Merged" : pr.state}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <div className="issue-ai-quick-bar">
                <span className="issue-section-caption">
                  <Sparkles size={13} /> Pulse AI solver
                </span>
                <div className="issue-ai-quick-actions">
                  <button
                    type="button"
                    className="issue-ai-quick-btn primary"
                    onClick={() => {
                      onClose();
                      onAskAi(detail, PRIMARY_SOLVER_ACTION.prompt);
                    }}
                  >
                    <Sparkles size={13} />
                    {PRIMARY_SOLVER_ACTION.label}
                  </button>
                  {SECONDARY_SOLVER_ACTIONS.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      className="issue-ai-quick-btn"
                      onClick={() => {
                        onClose();
                        onAskAi(detail, action.prompt);
                      }}
                    >
                      {action.label}
                    </button>
                  ))}
                  <div className="issue-ai-overflow-wrap">
                    <button
                      type="button"
                      className="issue-ai-quick-btn"
                      aria-expanded={moreActionsOpen}
                      onClick={() => setMoreActionsOpen((v) => !v)}
                    >
                      More
                    </button>
                    {moreActionsOpen && (
                      <div className="issue-ai-overflow-menu" role="menu">
                        {OVERFLOW_SOLVER_ACTIONS.map((action) => (
                          <button
                            key={action.label}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMoreActionsOpen(false);
                              onClose();
                              onAskAi(detail, action.prompt);
                            }}
                          >
                            {action.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="issue-drawer-description">
                <SafeMarkdown content={detail.body} />
              </div>

              <section className="issue-comments-section">
                <div className="issue-comments-head">
                  <h3>
                    <MessageSquare size={15} /> Discussion ({detail.commentsCount})
                  </h3>
                  <button
                    type="button"
                    className="issue-copy-ref-btn"
                    onClick={() => {
                      void navigator.clipboard.writeText(`#${detail.number} ${detail.title}`);
                    }}
                    title="Copy issue reference"
                  >
                    <Copy size={12} /> Copy ref
                  </button>
                </div>

                {detail.commentsCount === 0 ? (
                  <p className="issue-no-comments">No comments on this issue yet.</p>
                ) : (
                  <div className="issue-comments-list">
                    {comments.map((comment) => {
                      const isMaintainer =
                        comment.authorAssociation === "OWNER" ||
                        comment.authorAssociation === "MEMBER" ||
                        comment.authorAssociation === "COLLABORATOR";
                      return (
                        <article key={comment.id} className="issue-comment-card">
                          <div className="issue-comment-meta">
                            {comment.author && (
                              <span className="issue-user-chip">
                                <Image
                                  src={comment.author.avatarUrl}
                                  alt={comment.author.login}
                                  width={18}
                                  height={18}
                                  className="issue-avatar"
                                />
                                <strong>@{comment.author.login}</strong>
                              </span>
                            )}
                            {isMaintainer && (
                              <span className="issue-maintainer-badge">
                                {comment.authorAssociation.toLowerCase()}
                              </span>
                            )}
                            <span className="issue-comment-time">{relativeTime(comment.createdAt)}</span>
                          </div>
                          <div className="issue-comment-body">
                            <SafeMarkdown content={comment.body} />
                          </div>
                        </article>
                      );
                    })}

                    {commentsLoading && (
                      <div className="issue-drawer-skeleton">
                        <div className="skeleton-line md" />
                        <div className="skeleton-line lg" />
                      </div>
                    )}

                    {commentsHasNext && !commentsLoading && (
                      <button
                        type="button"
                        className="issue-load-more-btn"
                        onClick={() => void loadMoreComments()}
                      >
                        Load more comments
                      </button>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
