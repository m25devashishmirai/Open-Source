"use client";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ReleasesPanel } from "@/components/dashboard/history-and-releases-panels";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardReleasesPage() {
  const { analysis } = usePulse();

  return (
    <DashboardShell
      title="Release insights"
      description="Track shipping cadence, stable vs. prerelease tags, and expandable release notes."
      sectionLabel="Releases"
    >
      {analysis && <ReleasesPanel analysis={analysis} />}
    </DashboardShell>
  );
}
