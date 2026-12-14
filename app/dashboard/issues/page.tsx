"use client";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { IssueHealthPanel } from "@/components/dashboard/issue-and-contributor-panels";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardIssuesPage() {
  const { analysis } = usePulse();

  return (
    <DashboardShell
      title="Issue & PR responsiveness"
      description="Inspect first-response medians, closing times, PR merge velocity, and good first issues."
      sectionLabel="Issues"
    >
      {analysis && <IssueHealthPanel analysis={analysis} />}
    </DashboardShell>
  );
}
