"use client";

import { KeyRound, ShieldCheck } from "lucide-react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardSettingsPage() {
  const { analysis, hasSessionToken, openTokenModal } = usePulse();

  return (
    <DashboardShell
      title="Settings & methodology"
      description="Configure your session-only GitHub token and review Pulse's scoring methodology."
      sectionLabel="Settings"
    >
      {analysis && (
        <>
          <section className="panel">
            <div className="panel-heading compact">
              <div>
                <div className="eyebrow">GITHUB API QUOTA</div>
                <h2>Session authentication</h2>
                <p>
                  {hasSessionToken
                    ? "A session-only GitHub token is active in this browser tab."
                    : "Using unauthenticated GitHub REST requests (60 requests/hour)."}
                </p>
              </div>
              <button type="button" className="copy-report-button" onClick={openTokenModal}>
                <KeyRound size={14} />
                {hasSessionToken ? "Manage session token" : "Add session token"}
              </button>
            </div>
          </section>

          <section className="methodology" id="settings">
            <div className="methodology-icon">
              <ShieldCheck size={17} />
            </div>
            <div>
              <strong>How this score works</strong>
              <p>
                Activity 20% · issue responsiveness 20% · issue resolution 15% · contributor activity
                15% · release recency 15% · community engagement 15%. Metric coverage is the sum of
                weights for metrics with available data; unavailable signals are omitted and
                remaining weights are renormalized. Release recency measures time since the latest
                published stable release. This is a comparative heuristic, not an official GitHub
                metric.
              </p>
            </div>
            <a href="https://docs.github.com/en/rest" target="_blank" rel="noreferrer">
              API notes ↗
            </a>
          </section>
        </>
      )}
    </DashboardShell>
  );
}
