"use client";

import { ActivityPanel } from "@/components/dashboard/activity-panel";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardAnalyticsPage() {
  const { analysis, period, changePeriod } = usePulse();

  return (
    <DashboardShell
      title="Development analytics"
      description="Track commit cadence, issue flow, and pull request velocity."
      sectionLabel="Analytics"
    >
      {analysis && (
        <ActivityPanel analysis={analysis} period={period} onChangePeriod={changePeriod} />
      )}
    </DashboardShell>
  );
}
