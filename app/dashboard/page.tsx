"use client";

import { ArrowRight, GitCompareArrows } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { DiagnosticsPanel } from "@/components/dashboard/diagnostics-panel";
import { HealthOverview, KpiGrid } from "@/components/dashboard/health-overview";
import { HistoricalResponsivenessPanel } from "@/components/dashboard/history-and-releases-panels";
import { usePulse } from "@/components/shared/pulse-provider";
import { ENABLE_HISTORY } from "@/lib/config/features";

export default function DashboardOverviewPage() {
  const router = useRouter();
  const {
    analysis,
    health,
    comparison,
    addComparison,
    historyItems,
    historyPersistent,
    navigateSection,
  } = usePulse();

  // Backwards compatibility for legacy /dashboard#compare links
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash === "#compare") {
      router.replace(`/dashboard/compare${window.location.search}`);
    }
  }, [router]);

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
          {ENABLE_HISTORY && (
            <HistoricalResponsivenessPanel
              historyItems={historyItems}
              historyPersistent={historyPersistent}
            />
          )}
          <section className="panel compare-shortcut-card" aria-label="Repository comparison shortcut">
            <div className="compare-shortcut-copy">
              <div className="compare-shortcut-icon">
                <GitCompareArrows size={18} />
              </div>
              <div>
                <h3>Compare repositories</h3>
                <p>
                  {comparison.length > 0
                    ? `${comparison.length + 1} repositories selected for side-by-side comparison.`
                    : "Compare health, activity, and contributor metrics against up to two other repositories."}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="copy-report-button"
              onClick={() => navigateSection("Compare")}
            >
              Open comparison
              <ArrowRight size={14} />
            </button>
          </section>
        </>
      )}
    </DashboardShell>
  );
}
