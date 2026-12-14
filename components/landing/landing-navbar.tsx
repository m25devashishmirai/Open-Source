"use client";

import { ArrowUpRight, Github, Search } from "lucide-react";
import { PulseLogo } from "@/components/shared/pulse-logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";

interface LandingNavbarProps {
  dark: boolean;
  onToggleTheme: () => void;
  onOpenSearch: () => void;
  onOpenDashboard: () => void;
  onSelectPreview: (tab: "health" | "architecture" | "ai") => void;
}

export function LandingNavbar({
  dark,
  onToggleTheme,
  onOpenSearch,
  onOpenDashboard,
  onSelectPreview,
}: LandingNavbarProps) {
  return (
    <header className="landing-nav">
      <div className="landing-nav-inner">
        <PulseLogo />
        <nav className="landing-nav-links" aria-label="Landing navigation">
          <a href="#features">Features</a>
          <a
            href="#preview-architecture"
            onClick={(event) => {
              event.preventDefault();
              onSelectPreview("architecture");
            }}
          >
            Architecture
          </a>
          <a
            href="#preview-ai"
            onClick={(event) => {
              event.preventDefault();
              onSelectPreview("ai");
            }}
          >
            Pulse AI
          </a>
        </nav>
        <div className="landing-nav-actions">
          <button
            type="button"
            className="landing-icon-btn"
            onClick={onOpenSearch}
            aria-label="Quick search"
            title="Quick search (⌘K)"
          >
            <Search size={16} />
          </button>
          <a
            className="landing-icon-btn"
            href="https://github.com/m25devashishmirai/Open-Source"
            target="_blank"
            rel="noreferrer"
            aria-label="Pulse on GitHub"
            title="View Pulse on GitHub"
          >
            <Github size={16} />
          </a>
          <ThemeToggle dark={dark} onToggle={onToggleTheme} />
          <button type="button" className="landing-open-btn" onClick={onOpenDashboard}>
            Open Dashboard
            <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
    </header>
  );
}
