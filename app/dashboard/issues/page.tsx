"use client";

import { Suspense, useState } from "react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { IssueHealthPanel } from "@/components/dashboard/issue-and-contributor-panels";
import { IssuesExplorer } from "@/components/dashboard/issues-explorer";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardIssuesPage() {
  const { analysis, repoInput } = usePulse();
  const [activeTab, setActiveTab] = useState<"issues" | "analytics">(() => {
    if (typeof window === "undefined") return "issues";
    return new URLSearchParams(window.location.search).get("tab") === "analytics"
      ? "analytics"
      : "issues";
  });

  const activeRepo = analysis?.repository.full_name ?? repoInput;

  const switchTab = (tab: "issues" | "analytics") => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (tab === "analytics") url.searchParams.set("tab", "analytics");
      else url.searchParams.delete("tab");
      window.history.replaceState(null, "", url.toString());
    }
  };

  return (
    <DashboardShell
      title="Repository issues"
      description="Explore open issues, follow discussions and find your next contribution."
      sectionLabel="Issues"
    >
      <div className="issues-page-tabs-bar">
        <div className="issues-page-tabs" role="tablist" aria-label="Issues sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "issues"}
            className={activeTab === "issues" ? "active" : ""}
            onClick={() => switchTab("issues")}
          >
            Issues
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "analytics"}
            className={activeTab === "analytics" ? "active" : ""}
            onClick={() => switchTab("analytics")}
          >
            Issue Analytics
          </button>
        </div>
        {activeRepo && (
          <span className="issues-active-repo-pill" title="Active repository">
            {activeRepo}
          </span>
        )}
      </div>

      {activeTab === "issues" ? (
        activeRepo ? (
          <Suspense fallback={<div className="panel issue-empty-card"><p>Loading repository issues…</p></div>}>
            <IssuesExplorer repository={activeRepo} />
          </Suspense>
        ) : (
          <div className="panel issue-empty-card">
            <p>Select or analyze a GitHub repository to explore its issues.</p>
          </div>
        )
      ) : (
        analysis && <IssueHealthPanel analysis={analysis} />
      )}
    </DashboardShell>
  );
}
