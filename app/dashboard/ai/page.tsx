"use client";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { RepositoryAssistant } from "@/components/dashboard/repository-assistant";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardAiPage() {
  const { analysis, health } = usePulse();

  return (
    <DashboardShell
      title="Pulse AI copilot"
      description="Ask questions grounded strictly in the analyzed repository report."
      sectionLabel="Pulse AI"
    >
      {analysis && health && <RepositoryAssistant analysis={analysis} health={health} />}
    </DashboardShell>
  );
}
