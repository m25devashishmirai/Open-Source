"use client";

import { KeyRound, Menu, Search } from "lucide-react";
import { ThemeToggle } from "@/components/shared/theme-toggle";

interface TopbarProps {
  sectionLabel: string;
  dark: boolean;
  hasSessionToken: boolean;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onOpenTokenModal: () => void;
}

export function Topbar({
  sectionLabel,
  dark,
  hasSessionToken,
  onToggleTheme,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onOpenTokenModal,
}: TopbarProps) {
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
          <Search size={13} />
          <span>Quick search</span>
          <kbd>⌘K</kbd>
        </button>
        <button
          type="button"
          className={`token-trigger ${hasSessionToken ? "active" : ""}`}
          onClick={onOpenTokenModal}
          aria-label="Configure session GitHub token"
          title="Use a session-only GitHub token to bypass anonymous rate limits"
        >
          <KeyRound size={12} />
          <span>{hasSessionToken ? "Session token" : "Add token"}</span>
        </button>
        <span className="status-indicator">
          <i /> GitHub API connected
        </span>
        <ThemeToggle dark={dark} onToggle={onToggleTheme} className="icon-button theme-toggle" />
      </div>
    </header>
  );
}
