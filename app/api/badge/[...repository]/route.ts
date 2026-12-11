import { buildRepositoryBadgeSvg, renderBadgeSvg, type BadgeMetric } from "@/lib/badge/svg";
import { getAnalysis } from "@/lib/cache/analysis";
import { GitHubApiError } from "@/lib/github/client";
import { calculateHealth } from "@/lib/scoring/health";
import { parseRepositoryInput } from "@/lib/validation/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function svgResponse(svg: string, status: number, cacheControl: string): Response {
  return new Response(svg, {
    status,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ repository: string[] }> },
) {
  const url = new URL(request.url);
  const metricParam = url.searchParams.get("metric");
  const metric: BadgeMetric = metricParam === "response" ? "response" : "health";
  const customLabel = url.searchParams.get("label");

  try {
    const { repository: parts } = await context.params;
    const repository = parseRepositoryInput(parts.join("/"));
    const analysis = await getAnalysis(repository);
    const health = calculateHealth(analysis);
    const svg = buildRepositoryBadgeSvg(analysis, health, metric, customLabel);
    return svgResponse(
      svg,
      200,
      "public, max-age=1800, s-maxage=1800, stale-while-revalidate=3600",
    );
  } catch (error) {
    const label = customLabel?.trim() || (metric === "response" ? "median response" : "pulse health");
    if (error instanceof GitHubApiError) {
      const value = error.status === 404 ? "not found" : error.status === 429 || error.status === 403 ? "rate limited" : "unavailable";
      return svgResponse(renderBadgeSvg({ label, value, color: "#64748b" }), error.status, "no-store");
    }
    if (error instanceof Error && error.name === "ZodError") {
      return svgResponse(renderBadgeSvg({ label, value: "invalid repo", color: "#64748b" }), 400, "no-store");
    }
    console.error("Badge generation failed.", error instanceof Error ? error.name : "unknown");
    return svgResponse(renderBadgeSvg({ label, value: "unavailable", color: "#64748b" }), 502, "no-store");
  }
}
