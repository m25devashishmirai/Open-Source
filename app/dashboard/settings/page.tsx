"use client";

import {
  Database,
  ExternalLink,
  KeyRound,
  Monitor,
  Moon,
  PanelLeft,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { setSessionGitHubToken } from "@/components/dashboard/formatters";
import { useReducedMotion } from "@/components/dashboard/use-reduced-motion";
import { usePulse } from "@/components/shared/pulse-provider";

function subscribeCursorPref(cb: () => void) {
  window.addEventListener("pulse-cursor-change", cb);
  return () => window.removeEventListener("pulse-cursor-change", cb);
}

function readCursorPref(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem("pulse-cursor") !== "off";
}

export default function DashboardSettingsPage() {
  const {
    dark,
    toggleTheme,
    collapsed,
    toggleCollapsed,
    hasSessionToken,
    openTokenModal,
    history,
  } = usePulse();
  const reducedMotion = useReducedMotion();
  const [clearedHistory, setClearedHistory] = useState(false);

  const cursorEnabled = useSyncExternalStore(subscribeCursorPref, readCursorPref, () => true);

  function toggleCursorPref() {
    const next = !cursorEnabled;
    localStorage.setItem("pulse-cursor", next ? "on" : "off");
    window.dispatchEvent(new Event("pulse-cursor-change"));
  }

  function clearRecentRepositories() {
    localStorage.removeItem("pulse-history");
    window.dispatchEvent(new Event("pulse-history-change"));
    setClearedHistory(true);
    window.setTimeout(() => setClearedHistory(false), 2000);
  }

  function clearSessionToken() {
    setSessionGitHubToken("");
    window.dispatchEvent(new Event("pulse-token-change"));
  }

  return (
    <DashboardShell
      title="Settings"
      description="Appearance, accessibility, GitHub API connection, privacy, and scoring methodology."
      sectionLabel="Settings"
    >
      <div className="settings-sections">
        {/* Section A: Appearance */}
        <section className="panel settings-card">
          <div className="settings-card-head">
            <div>
              <h2>Appearance</h2>
              <p>Switch between Light and Dark workspace themes.</p>
            </div>
            <div className="period-segmented" role="group" aria-label="Theme selection">
              <button
                type="button"
                className={!dark ? "selected" : ""}
                onClick={() => {
                  if (dark) toggleTheme();
                }}
              >
                <Sun size={14} /> Light
              </button>
              <button
                type="button"
                className={dark ? "selected" : ""}
                onClick={() => {
                  if (!dark) toggleTheme();
                }}
              >
                <Moon size={14} /> Dark
              </button>
            </div>
          </div>
        </section>

        {/* Section B: Accessibility and Motion */}
        <section className="panel settings-card">
          <div className="settings-card-head">
            <div>
              <h2>Accessibility &amp; motion</h2>
              <p>
                System reduced-motion preference is currently{" "}
                <strong>{reducedMotion ? "enabled" : "off"}</strong>.
              </p>
            </div>
            <button
              type="button"
              className={`copy-report-button ${cursorEnabled ? "active" : ""}`}
              onClick={toggleCursorPref}
              aria-pressed={cursorEnabled}
            >
              <Sparkles size={14} />
              Landing cursor: {cursorEnabled ? "On" : "Off"}
            </button>
          </div>
        </section>

        {/* Section C: Workspace */}
        <section className="panel settings-card">
          <div className="settings-card-head">
            <div>
              <h2>Workspace</h2>
              <p>Manage persistent navigation layout preferences.</p>
            </div>
            <button type="button" className="copy-report-button" onClick={toggleCollapsed}>
              <PanelLeft size={14} />
              Sidebar: {collapsed ? "Collapsed" : "Expanded"}
            </button>
          </div>
        </section>

        {/* Section D: GitHub Connection */}
        <section className="panel settings-card">
          <div className="settings-card-head">
            <div>
              <h2>GitHub connection</h2>
              <p>
                {hasSessionToken
                  ? "A session-only GitHub token is active in this browser tab (5,000 req/hr quota)."
                  : "Using unauthenticated GitHub REST requests (60 requests/hour)."}
              </p>
            </div>
            <div className="settings-btn-row">
              <button type="button" className="copy-report-button" onClick={openTokenModal}>
                <KeyRound size={14} />
                {hasSessionToken ? "Manage session token" : "Add session token"}
              </button>
              {hasSessionToken && (
                <button type="button" className="copy-report-button" onClick={clearSessionToken}>
                  <Trash2 size={14} />
                  Clear token
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Section E: Data and Privacy */}
        <section className="panel settings-card">
          <div className="settings-card-head">
            <div>
              <h2>Data &amp; privacy</h2>
              <p>
                Theme, sidebar, and recent repositories ({history.length} saved) are stored locally
                in your browser. Session GitHub tokens are kept in tab-scoped sessionStorage only and
                never written to localStorage or URLs.
              </p>
            </div>
            <button
              type="button"
              className="copy-report-button"
              disabled={history.length === 0}
              onClick={clearRecentRepositories}
            >
              <Database size={14} />
              {clearedHistory ? "Cleared" : "Clear recent repositories"}
            </button>
          </div>
        </section>

        {/* Section F: About and Methodology */}
        <section className="methodology" id="settings">
          <div className="methodology-icon">
            <ShieldCheck size={17} />
          </div>
          <div>
            <strong>About Pulse Signature Edition 2.0 &amp; methodology</strong>
            <p>
              Activity 20% · issue responsiveness 20% · issue resolution 15% · contributor activity
              15% · release recency 15% · community engagement 15%. Metric coverage is the sum of
              weights for metrics with available data; unavailable signals are omitted and remaining
              weights are renormalized. Release recency measures time since the latest published
              stable release.
            </p>
          </div>
          <div className="settings-btn-row">
            <a
              href="https://github.com/m25devashishmirai/Open-Source"
              target="_blank"
              rel="noreferrer"
            >
              <Monitor size={13} /> GitHub repo <ExternalLink size={12} />
            </a>
            <a href="https://docs.github.com/en/rest" target="_blank" rel="noreferrer">
              API docs <ExternalLink size={12} />
            </a>
          </div>
        </section>
      </div>
    </DashboardShell>
  );
}
