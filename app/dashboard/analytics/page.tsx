"use client";

import { ActivityPanel } from "@/components/dashboard/activity-panel";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { HistoricalResponsivenessPanel } from "@/components/dashboard/history-and-releases-panels";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardAnalyticsPage() {
  const { analysis, period, changePeriod, historyItems, historyPersistent } = usePulse();

  return (
    <DashboardShell
      title="Development analytics"
      description="Track commit cadence, issue flow, pull request velocity, and historical responsiveness."
      sectionLabel="Analytics"
    >
      {analysis && (
        <>
          <ActivityPanel analysis={analysis} period={period} onChangePeriod={changePeriod} />
          <HistoricalResponsivenessPanel
            historyItems={historyItems}
            historyPersistent={historyPersistent}
          />
        </>
      )}
    </DashboardShell>
  );
}
