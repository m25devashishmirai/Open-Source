"use client";

import { Bell, KeyRound, Menu, Moon, Search, Sun } from "lucide-react";
import type { NavItem } from "./formatters";

interface TopbarProps {
  section: NavItem;
  dark: boolean;
  hasSessionToken: boolean;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onOpenTokenModal: () => void;
}

export function Topbar({
  section,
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
        <strong>{section}</strong>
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
        <button className="icon-button" type="button" aria-label="Notifications">
          <Bell size={17} />
        </button>
        <button
          className="icon-button theme-toggle"
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle theme"
        >
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <div className="top-avatar">P</div>
      </div>
    </header>
  );
}
