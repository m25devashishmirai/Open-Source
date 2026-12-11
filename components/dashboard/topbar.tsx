"use client";

import { Bell, Menu, Moon, Search, Sun } from "lucide-react";
import type { NavItem } from "./formatters";

interface TopbarProps {
  section: NavItem;
  dark: boolean;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
}

export function Topbar({
  section,
  dark,
  onToggleTheme,
  onOpenMobileMenu,
  onOpenCommandPalette,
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
