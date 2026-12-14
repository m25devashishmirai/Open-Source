"use client";

import { ArrowUpRight, Network, ShieldCheck, Sparkles } from "lucide-react";

export type PreviewTab = "health" | "architecture" | "ai";

const sampleBars = [34, 52, 46, 70, 64, 82, 74, 92, 68, 88, 95, 84];

interface ProductPreviewProps {
  activeTab: PreviewTab;
  onChangeTab: (tab: PreviewTab) => void;
  onOpenDashboard: (route: string) => void;
}

export function ProductPreview({ activeTab: tab, onChangeTab: setTab, onOpenDashboard }: ProductPreviewProps) {

  return (
    <section className="landing-section landing-secondary" id="preview">
      <div className="landing-section-head">
        <span className="landing-section-kicker">02 — Curated product preview</span>
        <h2>Inside the workspace.</h2>
      </div>
      <div className="preview-shell">
        <div className="preview-tabs">
          <div className="preview-tab-group" role="tablist" aria-label="Product preview">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "health"}
              data-active={tab === "health"}
              onClick={() => setTab("health")}
            >
              Health Score
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "architecture"}
              data-active={tab === "architecture"}
              onClick={() => setTab("architecture")}
            >
              Architecture
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "ai"}
              data-active={tab === "ai"}
              onClick={() => setTab("ai")}
            >
              Pulse AI
            </button>
          </div>
          <span className="landing-badge">Sample report · facebook/react</span>
        </div>

        {tab === "health" && (
          <div className="preview-body">
            <div className="preview-stat-box">
              <span className="landing-feature-idx">WEIGHTED HEALTH HEURISTIC</span>
              <strong>86 / 100</strong>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.6 }}>
                <ShieldCheck
                  size={15}
                  style={{ display: "inline", marginRight: 6, color: "var(--green)" }}
                />
                100% metric coverage across commit activity, issue responsiveness, PR merge speed,
                bus factor, and releases.
              </p>
            </div>
            <div className="preview-bars" aria-label="Illustrative weekly commit activity">
              {sampleBars.map((height, idx) => (
                <i key={idx} style={{ height: `${height}%` }} />
              ))}
            </div>
          </div>
        )}

        {tab === "architecture" && (
          <div className="preview-body">
            <div className="preview-stat-box">
              <span className="landing-feature-idx">SPATIAL &amp; FLOW EXPLORER</span>
              <strong style={{ fontSize: 28 }}>UI → API → Core → Data</strong>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.6 }}>
                <Network
                  size={15}
                  style={{ display: "inline", marginRight: 6, color: "var(--purple)" }}
                />
                Inspect layer dependencies, file-to-file imports, contributor readiness, and 3D
                directory structure.
              </p>
            </div>
            <div className="preview-stat-box">
              <span className="landing-feature-idx">DETECTED STACK SAMPLE</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {["TypeScript", "Next.js", "React", "Vitest", "Playwright", "GitHub Actions"].map(
                  (item) => (
                    <span key={item} className="outline-tag" style={{ fontSize: 12 }}>
                      {item}
                    </span>
                  ),
                )}
              </div>
            </div>
          </div>
        )}

        {tab === "ai" && (
          <div className="preview-body">
            <div className="preview-stat-box">
              <span className="landing-feature-idx">SAMPLE QUESTION</span>
              <strong style={{ fontSize: 20, color: "var(--text)" }}>
                &ldquo;How concentrated is contributor ownership?&rdquo;
              </strong>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.6 }}>
                <Sparkles
                  size={15}
                  style={{ display: "inline", marginRight: 6, color: "var(--purple)" }}
                />
                6 contributors in the top-100 sample account for 50% of sampled commits (top author
                share: 11%).
              </p>
            </div>
            <div className="preview-stat-box">
              <span className="landing-feature-idx">GROUNDED IN LIVE METRICS</span>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 14, lineHeight: 1.6 }}>
                Pulse AI answers directly from the analyzed GitHub report with zero fabricated
                metrics, available across every dashboard route.
              </p>
            </div>
          </div>
        )}

        <div>
          <button
            type="button"
            className="landing-open-btn"
            onClick={() =>
              onOpenDashboard(
                tab === "architecture"
                  ? "/dashboard/architecture"
                  : tab === "ai"
                    ? "/dashboard/ai"
                    : "/dashboard",
              )
            }
          >
            Open live workspace
            <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
    </section>
  );
}
