import { ImageResponse } from "next/og";
import { getAnalysis } from "@/lib/cache/analysis";
import { calculateHealth } from "@/lib/scoring/health";
import { parseReportSearch } from "@/lib/validation/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function formatCompact(value: number): string {
  return Intl.NumberFormat("en", {
    notation: value > 9999 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDuration(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return "No data";
  if (hours < 24) return `${hours < 1 ? "<1" : Math.round(hours)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

function truncateText(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const report = parseReportSearch(url.search);

  let scoreText = "—";
  let statusText = "Public repository report";
  let coverageText = "Live GitHub metrics";
  let description = "Activity, issue responsiveness, bus factor, and release cadence.";
  let responseText = "—";
  let prMergeText = "—";
  let busFactorText = "—";
  let starsText = "—";

  try {
    const analysis = await getAnalysis(report.repository);
    const health = calculateHealth(analysis);
    scoreText = health.score === null ? "—" : String(health.score);
    statusText =
      health.score === null
        ? "Not enough data"
        : health.score >= 75
          ? "Looking healthy"
          : health.score >= 50
            ? "Room to improve"
            : "Needs attention";
    coverageText = `${health.coverage}% metric coverage`;
    description = truncateText(analysis.repository.description || description, 95);
    responseText = formatDuration(analysis.issues.medianFirstResponseHours);
    prMergeText = formatDuration(analysis.pulls.medianMergeHours);
    const bf = analysis.contributors.busFactor50;
    busFactorText = bf === null || bf === undefined ? "—" : `${bf} ${bf === 1 ? "author" : "authors"}`;
    starsText = formatCompact(analysis.repository.stargazers_count);
  } catch {
    // Fall back to a clean summary card if GitHub rate limits or repository lookup fails.
  }

  const periodLabel = report.period === 52 ? "1Y" : `${report.period}W`;
  const compareLabel =
    report.comparisons.length > 0 ? `+${report.comparisons.length} compared` : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#0c0e14",
          color: "#ececf3",
          padding: "48px 56px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "10px",
                background: "#7664eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "20px",
                fontWeight: 800,
                color: "#fff",
              }}
            >
              p
            </div>
            <div style={{ display: "flex", fontSize: "28px", fontWeight: 800 }}>
              <span>pulse</span>
              <span style={{ color: "#8978ff" }}>.</span>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {compareLabel && (
              <div
                style={{
                  display: "flex",
                  fontSize: "16px",
                  color: "#c4b8ff",
                  background: "#25223a",
                  border: "1px solid #3c3661",
                  borderRadius: "8px",
                  padding: "6px 14px",
                }}
              >
                {compareLabel}
              </div>
            )}
            <div
              style={{
                display: "flex",
                fontSize: "16px",
                color: "#c0c2cd",
                background: "#171a24",
                border: "1px solid #232631",
                borderRadius: "8px",
                padding: "6px 14px",
              }}
            >
              {periodLabel} window
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", fontSize: "15px", letterSpacing: "0.14em", color: "#8978ff" }}>
            OPEN SOURCE HEALTH REPORT
          </div>
          <div style={{ display: "flex", fontSize: "48px", fontWeight: 700 }}>
            {report.repository}
          </div>
          <div style={{ display: "flex", fontSize: "22px", color: "#858896" }}>
            {description}
          </div>
        </div>

        <div style={{ display: "flex", gap: "20px", alignItems: "stretch" }}>
          <div
            style={{
              width: "340px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              background: "#12151d",
              border: "1px solid #232631",
              borderRadius: "16px",
              padding: "24px 28px",
            }}
          >
            <div style={{ display: "flex", fontSize: "14px", color: "#858896", letterSpacing: "0.1em" }}>
              HEALTH SCORE
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: "8px", marginTop: "6px" }}>
              <span style={{ fontSize: "64px", fontWeight: 800, color: "#8978ff" }}>{scoreText}</span>
              <span style={{ fontSize: "22px", color: "#858896" }}>/ 100</span>
            </div>
            <div style={{ display: "flex", fontSize: "18px", fontWeight: 600, color: "#58d4a0", marginTop: "4px" }}>
              {statusText}
            </div>
            <div style={{ display: "flex", fontSize: "15px", color: "#858896", marginTop: "4px" }}>
              {coverageText}
            </div>
          </div>

          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", gap: "14px", flex: 1 }}>
              {[
                { label: "MEDIAN FIRST RESPONSE", value: responseText },
                { label: "PR MERGE TIME", value: prMergeText },
              ].map((stat) => (
                <div
                  key={stat.label}
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    background: "#12151d",
                    border: "1px solid #232631",
                    borderRadius: "14px",
                    padding: "18px 22px",
                  }}
                >
                  <div style={{ display: "flex", fontSize: "13px", color: "#858896", letterSpacing: "0.08em" }}>
                    {stat.label}
                  </div>
                  <div style={{ display: "flex", fontSize: "32px", fontWeight: 700, marginTop: "6px" }}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: "14px", flex: 1 }}>
              {[
                { label: "BUS FACTOR (50%)", value: busFactorText },
                { label: "STARS", value: starsText },
              ].map((stat) => (
                <div
                  key={stat.label}
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    background: "#12151d",
                    border: "1px solid #232631",
                    borderRadius: "14px",
                    padding: "18px 22px",
                  }}
                >
                  <div style={{ display: "flex", fontSize: "13px", color: "#858896", letterSpacing: "0.08em" }}>
                    {stat.label}
                  </div>
                  <div style={{ display: "flex", fontSize: "32px", fontWeight: 700, marginTop: "6px" }}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control": "public, max-age=1800, s-maxage=1800, stale-while-revalidate=3600",
      },
    },
  );
}
