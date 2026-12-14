"use client";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ContributorsPanel } from "@/components/dashboard/issue-and-contributor-panels";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardContributorsPage() {
  const { analysis } = usePulse();

  return (
    <DashboardShell
      title="Contributor insights"
      description="Measure bus factor, top-author concentration, and active community contributors."
      sectionLabel="Contributors"
    >
      {analysis && <ContributorsPanel analysis={analysis} />}
    </DashboardShell>
  );
}
