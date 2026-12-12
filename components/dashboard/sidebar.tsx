"use client";

import {
  Activity,
  BarChart3,
  CircleHelp,
  GitPullRequest,
  History,
  LayoutDashboard,
  Network,
  Settings2,
  PanelLeftClose,
  PanelLeftOpen,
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
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectSection: (name: NavItem) => void;
  comparisonCount: number;
  mobileMenu: boolean;
  onCloseMobileMenu: () => void;
}

export function Sidebar({
  section,
  collapsed,
  onToggleCollapse,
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
        <span className="brand-word">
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
      <button className="signature-collapse icon-button" type="button"
        aria-controls="pulse-navigation" aria-expanded={!collapsed}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={onToggleCollapse}>
        {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
      </button>
      <nav className="nav-groups" id="pulse-navigation" aria-label="Dashboard">
        {navGroups.map((group) => (
          <div className="nav-group" key={group.title}>
            <div className="nav-label">{group.title}</div>
            {group.items.map(({ name, icon: Icon }) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                title={name}
                aria-current={section === name ? "location" : undefined}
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
      </nav>
    </aside>
  );
}
