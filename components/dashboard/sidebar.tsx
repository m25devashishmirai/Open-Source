"use client";

import {
  Activity,
  BarChart3,
  CircleHelp,
  GitPullRequest,
  Home,
  LayoutDashboard,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { PulseLogo } from "@/components/shared/pulse-logo";

export interface SidebarNavItem {
  label: string;
  route: string;
  icon: React.ReactNode;
  badge?: number;
}

interface SidebarProps {
  activePath: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate: (route: string) => void;
  onReturnHome: () => void;
  comparisonCount: number;
  mobileMenu: boolean;
  onCloseMobileMenu: () => void;
}

export function Sidebar({
  activePath,
  collapsed,
  onToggleCollapse,
  onNavigate,
  onReturnHome,
  comparisonCount,
  mobileMenu,
  onCloseMobileMenu,
}: SidebarProps) {
  const workspaceItems: SidebarNavItem[] = [
    { label: "Overview", route: "/dashboard", icon: <LayoutDashboard size={19} strokeWidth={1.8} /> },
    { label: "Analytics", route: "/dashboard/analytics", icon: <BarChart3 size={19} strokeWidth={1.8} /> },
    { label: "Architecture", route: "/dashboard/architecture", icon: <Network size={19} strokeWidth={1.8} /> },
    { label: "Contributors", route: "/dashboard/contributors", icon: <Users size={19} strokeWidth={1.8} /> },
    { label: "Issues", route: "/dashboard/issues", icon: <CircleHelp size={19} strokeWidth={1.8} /> },
    { label: "Releases", route: "/dashboard/releases", icon: <GitPullRequest size={19} strokeWidth={1.8} /> },
  ];

  const toolItems: SidebarNavItem[] = [
    { label: "Pulse AI", route: "/dashboard/ai", icon: <Sparkles size={19} strokeWidth={1.8} /> },
    {
      label: "Compare",
      route: "/dashboard#compare",
      icon: <Activity size={19} strokeWidth={1.8} />,
      badge: comparisonCount > 0 ? comparisonCount + 1 : undefined,
    },
  ];

  const isActive = (route: string) => {
    if (route === "/dashboard#compare") return false;
    return activePath === route;
  };

  return (
    <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
      <div className="sidebar-brand-row">
        <PulseLogo
          compact={collapsed}
          onClick={(event) => {
            event.preventDefault();
            onReturnHome();
          }}
        />
        <button
          type="button"
          className="icon-button signature-collapse"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
        <button
          className="mobile-close icon-button"
          type="button"
          onClick={onCloseMobileMenu}
          aria-label="Close menu"
        >
          <X size={18} />
        </button>
      </div>

      <div className="nav-groups">
        <div className="nav-group">
          <div className="nav-label">Workspace</div>
          {workspaceItems.map((item) => (
            <button
              key={item.route}
              type="button"
              title={collapsed ? item.label : undefined}
              onClick={() => {
                onNavigate(item.route);
                onCloseMobileMenu();
              }}
              className={`nav-item ${isActive(item.route) ? "active" : ""}`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-divider" />

        <div className="nav-group">
          <div className="nav-label">Tools</div>
          {toolItems.map((item) => (
            <button
              key={item.route}
              type="button"
              title={collapsed ? item.label : undefined}
              onClick={() => {
                onNavigate(item.route);
                onCloseMobileMenu();
              }}
              className={`nav-item ${isActive(item.route) ? "active" : ""} ${item.label === "Pulse AI" ? "nav-item-ai" : ""}`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge && <span className="nav-count">{item.badge}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="sidebar-bottom">
        <button
          type="button"
          title={collapsed ? "Settings" : undefined}
          onClick={() => {
            onNavigate("/dashboard/settings");
            onCloseMobileMenu();
          }}
          className={`nav-item ${isActive("/dashboard/settings") ? "active" : ""}`}
        >
          <Settings2 size={19} strokeWidth={1.8} />
          <span>Settings</span>
        </button>
        <button
          type="button"
          className="nav-item"
          title={collapsed ? "Landing page" : undefined}
          onClick={onReturnHome}
        >
          <Home size={19} strokeWidth={1.8} />
          <span>Landing page</span>
        </button>
      </div>
    </aside>
  );
}
