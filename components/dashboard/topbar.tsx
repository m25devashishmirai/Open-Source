"use client";

import { KeyRound, Menu, Search } from "lucide-react";
import { useSyncExternalStore } from "react";
import { ThemeToggle } from "@/components/shared/theme-toggle";

export type GitHubConnectionState =
  | "checking"
  | "connected"
  | "rate_limited"
  | "auth_required"
  | "offline"
  | "failed"
  | "cached";

interface TopbarProps {
  sectionLabel: string;
  dark: boolean;
  hasSessionToken: boolean;
  connectionState?: GitHubConnectionState;
  connectionDetail?: string;
  onRetryConnection?: () => void;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onOpenTokenModal: () => void;
}

const STATE_LABELS: Record<GitHubConnectionState, string> = {
  checking: "Checking connection",
  connected: "Connected",
  rate_limited: "Rate limited",
  auth_required: "Authentication required",
  offline: "Offline",
  failed: "Request failed",
  cached: "Cached report",
};

function readShortcutHint(): string {
  if (typeof navigator === "undefined") return "⌘K";
  const platform = navigator.platform || navigator.userAgent || "";
  return /mac|iphone|ipad/i.test(platform) ? "⌘ K" : "Ctrl K";
}

export function Topbar({
  sectionLabel,
  dark,
  hasSessionToken,
  connectionState = "connected",
  connectionDetail,
  onRetryConnection,
  onToggleTheme,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onOpenTokenModal,
}: TopbarProps) {
  const shortcutHint = useSyncExternalStore(
    () => () => undefined,
    readShortcutHint,
    () => "⌘ K",
  );

  const label = STATE_LABELS[connectionState];
  const tooltip =
    connectionDetail ||
    (connectionState === "cached"
      ? "Serving cached repository analysis without issuing extra GitHub API calls."
      : connectionState === "rate_limited"
        ? "GitHub anonymous API rate limit reached. Add a session token or retry later."
        : connectionState === "auth_required"
          ? "GitHub authentication failed or requires a valid token."
          : connectionState === "offline"
            ? "Browser reports no active network connection."
            : connectionState === "failed"
              ? "Last GitHub repository request failed."
              : hasSessionToken
                ? "Connected to GitHub API using your session token."
                : "Connected to GitHub REST API (unauthenticated).");

  return (
    <header className="topbar">
      <button
        className="mobile-menu icon-button"
        type="button"
        onClick={onOpenMobileMenu}
        aria-label="Open menu"
      >
        <Menu size={19} />
      </button>
      <div className="breadcrumbs">
        <span>Workspace</span>
        <span className="crumb-slash">/</span>
        <strong>{sectionLabel}</strong>
      </div>
      <div className="top-actions">
        <button
          type="button"
          className="cmd-trigger"
          onClick={onOpenCommandPalette}
          aria-label="Open command palette"
        >
          <Search size={14} />
          <span>Quick search</span>
          <kbd>{shortcutHint}</kbd>
        </button>
        <button
          type="button"
          className={`token-trigger ${hasSessionToken ? "active" : ""}`}
          onClick={onOpenTokenModal}
          aria-label="Configure session GitHub token"
          title="Use a session-only GitHub token to bypass anonymous rate limits"
        >
          <KeyRound size={13} />
          <span>{hasSessionToken ? "Session token" : "Add token"}</span>
        </button>
        <span
          className="status-indicator"
          data-state={connectionState}
          title={tooltip}
          aria-label={`GitHub API status: ${label}`}
        >
          <i aria-hidden="true" />
          <span>{label}</span>
          {connectionState === "failed" && onRetryConnection && (
            <button type="button" className="status-retry-btn" onClick={onRetryConnection}>
              Retry
            </button>
          )}
        </span>
        <ThemeToggle dark={dark} onToggle={onToggleTheme} className="icon-button theme-toggle" />
      </div>
    </header>
  );
}
