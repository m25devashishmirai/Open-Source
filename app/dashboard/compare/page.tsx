"use client";

import { ComparePanel } from "@/components/dashboard/compare-panel";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardComparePage() {
  const {
    analysis,
    allCompared,
    compareInput,
    setCompareInput,
    compareLoading,
    compareError,
    copyFeedback,
    addComparison,
    removeComparison,
    loadBenchmarkPreset,
    copyReportLink,
  } = usePulse();

  return (
    <DashboardShell
      title="Compare repositories"
      description="Compare health, activity and contribution metrics side by side."
      sectionLabel="Compare"
    >
      {analysis && (
        <ComparePanel
          allCompared={allCompared}
          compareInput={compareInput}
          onChangeCompareInput={setCompareInput}
          compareLoading={compareLoading}
          compareError={compareError}
          copyFeedback={copyFeedback}
          onAddComparison={() => void addComparison()}
          onRemoveComparison={removeComparison}
          onLoadPreset={(repos) => void loadBenchmarkPreset(repos)}
          onCopyReportLink={() => void copyReportLink()}
        />
      )}
    </DashboardShell>
  );
}
