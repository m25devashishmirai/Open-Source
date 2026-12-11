"use client";

import { AlertTriangle, Check, CheckCircle2, Copy, Download, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { formatReportMarkdown } from "@/lib/export/markdown";
import { generateDiagnostics, type DiagnosticSeverity } from "@/lib/scoring/diagnostics";
import type { HealthScore, RepositoryAnalysis } from "@/types";

function SeverityIcon({ severity }: { severity: DiagnosticSeverity }) {
  if (severity === "positive") return <CheckCircle2 size={15} />;
  if (severity === "critical") return <ShieldAlert size={15} />;
  return <AlertTriangle size={15} />;
}

export function DiagnosticsPanel({
  analysis,
  health,
}: {
  analysis: RepositoryAnalysis;
  health: HealthScore;
}) {
  const [markdownCopied, setMarkdownCopied] = useState(false);
  const diagnostics = useMemo(() => generateDiagnostics(analysis, health), [analysis, health]);

  async function copyMarkdown() {
    const markdown = formatReportMarkdown(analysis, health, diagnostics, window.location.href);
    try {
      await navigator.clipboard.writeText(markdown);
      setMarkdownCopied(true);
      window.setTimeout(() => setMarkdownCopied(false), 2500);
    } catch {
      setMarkdownCopied(false);
    }
  }

  function downloadJson() {
    const payload = JSON.stringify({ analysis, health, diagnostics }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${analysis.repository.full_name.replace("/", "-")}-pulse.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel diagnostics-panel" aria-label="Maintainer diagnostics">
      <div className="panel-heading compact">
        <div>
          <div className="eyebrow">MAINTAINER DIAGNOSTICS</div>
          <h2>Actionable signals</h2>
        </div>
        <div className="report-actions">
          <button
            type="button"
            className="copy-report-button"
            onClick={() => void copyMarkdown()}
            title="Copy full report as Markdown"
          >
            {markdownCopied ? <Check size={13} /> : <Copy size={13} />}
            {markdownCopied ? "Markdown copied" : "Export Markdown"}
          </button>
          <button
            type="button"
            className="copy-report-button"
            onClick={downloadJson}
            title="Download full analysis as JSON"
          >
            <Download size={13} />
            Export JSON
          </button>
        </div>
      </div>

      <div className="diagnostics-grid">
        {diagnostics.map((item) => (
          <div key={item.id} className={`diagnostic-card ${item.severity}`}>
            <div className={`diagnostic-icon ${item.severity}`}>
              <SeverityIcon severity={item.severity} />
            </div>
            <div className="diagnostic-copy">
              <strong>{item.title}</strong>
              <p>{item.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
