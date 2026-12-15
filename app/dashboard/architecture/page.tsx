"use client";

import dynamic from "next/dynamic";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { usePulse } from "@/components/shared/pulse-provider";

const ArchitecturePanel = dynamic(
  () =>
    import("@/components/dashboard/architecture-panel").then((mod) => ({
      default: mod.ArchitecturePanel,
    })),
  {
    ssr: false,
    loading: () => <div className="pulse-skeleton-card" style={{ height: 480 }} />,
  },
);

export default function DashboardArchitecturePage() {
  const { analysis } = usePulse();

  return (
    <DashboardShell
      title="Architecture explorer"
      description="Understand how this repository is built and how its components work together."
      sectionLabel="Architecture"
    >
      {analysis && (
        <ArchitecturePanel
          repository={analysis.repository.full_name}
          defaultBranch={analysis.repository.default_branch}
        />
      )}
    </DashboardShell>
  );
}
