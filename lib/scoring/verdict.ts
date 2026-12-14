import type { HealthScore, RepositoryAnalysis } from "@/types";

export interface AdoptionVerdict {
  tier: "ready" | "caution" | "risk";
  label: string;
  summary: string;
  suggestions: string[];
}

export interface BenchmarkPreset {
  id: string;
  label: string;
  repos: string[];
}

export const benchmarkPresets: BenchmarkPreset[] = [
  { id: "frontend", label: "Frontend Frameworks", repos: ["facebook/react", "vuejs/core", "sveltejs/svelte"] },
  { id: "meta", label: "Meta-Frameworks", repos: ["vercel/next.js", "remix-run/react-router", "withastro/astro"] },
  { id: "build", label: "Build Tools", repos: ["vitejs/vite", "webpack/webpack", "evanw/esbuild"] },
  { id: "python-web", label: "Python APIs", repos: ["fastapi/fastapi", "pallets/flask", "django/django"] },
];

function suggestAlternatives(analysis: RepositoryAnalysis): string[] {
  const current = analysis.repository.full_name.toLowerCase();
  const lang = (analysis.repository.language ?? "").toLowerCase();

  let pool = ["facebook/react", "vercel/next.js", "vitejs/vite"];
  if (lang === "python") pool = ["fastapi/fastapi", "pallets/flask", "django/django"];
  else if (lang === "rust") pool = ["tokio-rs/tokio", "serde-rs/serde", "astral-sh/ruff"];
  else if (lang === "go") pool = ["gin-gonic/gin", "spf13/cobra", "caddyserver/caddy"];
  else if (current.includes("react") || current.includes("vue") || current.includes("svelte")) {
    pool = ["facebook/react", "vuejs/core", "sveltejs/svelte"];
  }

  return pool
    .filter(
      (repo) =>
        repo.toLowerCase() !== current &&
        repo.split("/")[1].toLowerCase() !== analysis.repository.name.toLowerCase(),
    )
    .slice(0, 2);
}

export function computeAdoptionVerdict(
  analysis: RepositoryAnalysis,
  health: HealthScore,
): AdoptionVerdict {
  const commits12w = analysis.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0);
  const busFactor = analysis.contributors.busFactor50;
  const score = health.score;
  const availableSignals = health.metrics.filter((metric) => metric.score !== null).length;
  const suggestions = suggestAlternatives(analysis);

  if (score === null || health.coverage < 50) {
    return {
      tier: "caution",
      label: "Limited data available",
      summary:
        score === null
          ? "Not enough public activity signals to issue a confident adoption verdict."
          : `Score based on ${availableSignals} of 6 weighted signals (${health.coverage}% coverage). More repository data is needed for a reliable assessment.`,
      suggestions,
    };
  }

  if (score >= 75 && busFactor !== 1 && (analysis.activity.weekly.length === 0 || commits12w > 0)) {
    return {
      tier: "ready",
      label: "Strong activity",
      summary: "Consistent commit pace, responsive issue handling, and broad contributor activity in the sampled signals.",
      suggestions,
    };
  }

  if (score >= 50 && commits12w > 0) {
    return {
      tier: "caution",
      label: busFactor === 1 ? "Watch maintainer concentration" : "Active · watch risks",
      summary:
        busFactor === 1
          ? "Maintained primarily by a single contributor in the top-100 sample; review fallback plans."
          : "Development activity is active, though issue responsiveness or release cadence is affecting the overall score.",
      suggestions,
    };
  }

  return {
    tier: "risk",
    label: "Evaluate carefully",
    summary: "Low recent activity or slow issue/PR turnaround. Compare alternatives before adopting.",
    suggestions,
  };
}
