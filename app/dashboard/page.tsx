"use client";

import { ComparePanel } from "@/components/dashboard/compare-panel";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { DiagnosticsPanel } from "@/components/dashboard/diagnostics-panel";
import { HealthOverview, KpiGrid } from "@/components/dashboard/health-overview";
import { HistoricalResponsivenessPanel } from "@/components/dashboard/history-and-releases-panels";
import { usePulse } from "@/components/shared/pulse-provider";

export default function DashboardOverviewPage() {
  const {
    analysis,
    health,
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
    historyItems,
    historyPersistent,
    navigateSection,
  } = usePulse();

  return (
    <DashboardShell
      title="Project overview"
      description="Repository health, architecture and development insights."
      sectionLabel="Overview"
    >
      {analysis && health && (
        <>
          <HealthOverview
            analysis={analysis}
            health={health}
            repositoryName={analysis.repository.full_name}
            onCompareSuggested={(repo) => {
              void addComparison(repo);
              navigateSection("Compare");
            }}
          />
          <KpiGrid analysis={analysis} />
          <DiagnosticsPanel analysis={analysis} health={health} />
          <HistoricalResponsivenessPanel
            historyItems={historyItems}
            historyPersistent={historyPersistent}
          />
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
        </>
      )}
    </DashboardShell>
  );
}
