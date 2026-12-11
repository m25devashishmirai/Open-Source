import type { HealthScore, RepositoryAnalysis } from "@/types";

export type BadgeMetric = "health" | "response";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function estimateTextWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if ("ilIj1.,:;|! ".includes(ch)) width += 4.2;
    else if ("mwMW@%".includes(ch)) width += 9.2;
    else if (ch >= "A" && ch <= "Z") width += 7.5;
    else width += 6.4;
  }
  return Math.ceil(width);
}

function formatResponseBadge(hours: number | null): { text: string; color: string } {
  if (hours === null || !Number.isFinite(hours)) {
    return { text: "no data", color: "#64748b" };
  }
  const text = hours < 24 ? `${hours < 1 ? "<1" : Math.round(hours)}h` : `${(hours / 24).toFixed(1)}d`;
  const color = hours <= 24 ? "#16a34a" : hours <= 72 ? "#d97706" : "#dc2626";
  return { text, color };
}

function formatHealthBadge(health: HealthScore): { text: string; color: string } {
  if (health.score === null) {
    return { text: "n/a", color: "#64748b" };
  }
  const color = health.score >= 70 ? "#16a34a" : health.score >= 40 ? "#d97706" : "#dc2626";
  return { text: `${health.score}/100`, color };
}

export function renderBadgeSvg(options: {
  label: string;
  value: string;
  color: string;
}): string {
  const label = options.label.trim().slice(0, 32) || "pulse";
  const value = options.value.trim().slice(0, 32) || "n/a";
  const leftWidth = estimateTextWidth(label) + 14;
  const rightWidth = estimateTextWidth(value) + 14;
  const totalWidth = leftWidth + rightWidth;
  const leftX = (leftWidth / 2).toFixed(1);
  const rightX = (leftWidth + rightWidth / 2).toFixed(1);
  const escapedLabel = escapeXml(label);
  const escapedValue = escapeXml(value);
  const title = escapeXml(`${label}: ${value}`);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="20" role="img" aria-label="${title}">
  <title>${title}</title>
  <linearGradient id="pulse-badge-grad" x2="0" y2="100%">
    <stop offset="0" stop-color="#fff" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="pulse-badge-clip">
    <rect width="${totalWidth}" height="20" rx="4" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#pulse-badge-clip)">
    <rect width="${leftWidth}" height="20" fill="#232631"/>
    <rect x="${leftWidth}" width="${rightWidth}" height="20" fill="${escapeXml(options.color)}"/>
    <rect width="${totalWidth}" height="20" fill="url(#pulse-badge-grad)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text x="${leftX}" y="15" fill="#010101" fill-opacity=".3">${escapedLabel}</text>
    <text x="${leftX}" y="14" fill="#ececf3">${escapedLabel}</text>
    <text x="${rightX}" y="15" fill="#010101" fill-opacity=".3">${escapedValue}</text>
    <text x="${rightX}" y="14" fill="#fff">${escapedValue}</text>
  </g>
</svg>`;
}

export function buildRepositoryBadgeSvg(
  analysis: RepositoryAnalysis,
  health: HealthScore,
  metric: BadgeMetric = "health",
  customLabel?: string | null,
): string {
  if (metric === "response") {
    const formatted = formatResponseBadge(analysis.issues.medianFirstResponseHours);
    return renderBadgeSvg({
      label: customLabel?.trim() || "median response",
      value: formatted.text,
      color: formatted.color,
    });
  }
  const formatted = formatHealthBadge(health);
  return renderBadgeSvg({
    label: customLabel?.trim() || "pulse health",
    value: formatted.text,
    color: formatted.color,
  });
}
