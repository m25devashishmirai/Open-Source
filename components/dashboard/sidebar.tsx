"use client";

import {
  Activity,
  BarChart3,
  ChevronDown,
  CircleHelp,
  Code2,
  GitPullRequest,
  History,
  LayoutDashboard,
  Network,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import type { NavItem } from "./formatters";

export const navGroups = [
  {
    title: "WORKSPACE",
    items: [
      { name: "Overview" as const, icon: LayoutDashboard },
      { name: "Analytics" as const, icon: BarChart3 },
      { name: "Architecture" as const, icon: Network },
      { name: "Contributors" as const, icon: Users },
      { name: "Issues" as const, icon: CircleHelp },
      { name: "Releases" as const, icon: GitPullRequest },
    ],
  },
  {
    title: "TOOLS",
    items: [
      { name: "Compare" as const, icon: Activity },
      { name: "History" as const, icon: History },
      { name: "Settings" as const, icon: Settings2 },
    ],
  },
];

interface SidebarProps {
  section: NavItem;
  onSelectSection: (name: NavItem) => void;
  comparisonCount: number;
  mobileMenu: boolean;
  onCloseMobileMenu: () => void;
}

export function Sidebar({
  section,
  onSelectSection,
  comparisonCount,
  mobileMenu,
  onCloseMobileMenu,
}: SidebarProps) {
  return (
    <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
      <div className="brand">
        <div className="brand-mark">
          <Activity size={18} strokeWidth={2.6} />
        </div>
        <span>
          pulse<span className="brand-dot">.</span>
        </span>
        <button
          className="mobile-close icon-button"
          onClick={onCloseMobileMenu}
          aria-label="Close menu"
        >
          <X size={18} />
        </button>
      </div>
      <button className="workspace-switch" type="button">
        <span className="workspace-avatar">
          <Code2 size={16} />
        </span>
        <span className="workspace-copy">
          <strong>Open source</strong>
          <small>Personal workspace</small>
        </span>
        <ChevronDown size={15} />
      </button>
      <div className="nav-groups">
        {navGroups.map((group) => (
          <div className="nav-group" key={group.title}>
            <div className="nav-label">{group.title}</div>
            {group.items.map(({ name, icon: Icon }) => (
              <button
                key={name}
                type="button"
                onClick={() => onSelectSection(name)}
                className={`nav-item ${section === name ? "active" : ""}`}
              >
                <Icon size={17} strokeWidth={1.8} />
                <span>{name}</span>
                {name === "Compare" && comparisonCount > 0 && (
                  <span className="nav-count">{comparisonCount + 1}</span>
                )}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="sidebar-bottom">
        <div className="sidebar-tip">
          <div className="tip-icon">
            <ShieldCheck size={17} />
          </div>
          <strong>Data, with context</strong>
          <p>Every metric includes its coverage and sampling limits.</p>
          <button type="button" onClick={() => onSelectSection("Settings")}>
            How scoring works <span>↗</span>
          </button>
        </div>
        <button className="profile-button" type="button">
          <div className="profile-avatar">P</div>
          <span>
            <strong>Project explorer</strong>
            <small>Free plan</small>
          </span>
          <Settings2 size={16} />
        </button>
      </div>
    </aside>
  );
}
