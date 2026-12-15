import { parseRepositoryInput } from "@/lib/validation/repository";
import type { ReportPeriod } from "@/lib/validation/report";
import type { RepositoryAnalysis } from "@/types";

export const initialRepo = "facebook/react";
export const periods = [12, 26, 52] as const;

export type Period = ReportPeriod;
export type ActivityView = "commits" | "issues" | "pulls" | "contributors";
export type NavItem =
  | "Overview"
  | "Analytics"
  | "Architecture"
  | "Contributors"
  | "Issues"
  | "Releases"
  | "Compare"
  | "History"
  | "Settings";

export function formatNumber(value: number): string {
  return Intl.NumberFormat("en", {
    notation: value > 9999 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatDate(value: string | null): string {
  return value
    ? new Date(value).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })
    : "—";
}

export function formatDuration(hours: number | null): string {
  if (hours === null) return "No data";
  if (hours < 24) return `${hours < 1 ? "<1" : Math.round(hours)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

export function subscribeToHistory(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("pulse-history-change", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("pulse-history-change", callback);
  };
}

export function readHistorySnapshot() {
  return localStorage.getItem("pulse-history") ?? "[]";
}

export function parseHistory(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

const SESSION_TOKEN_KEY = "pulse-github-token";

export function getSessionGitHubToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(SESSION_TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setSessionGitHubToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = token.trim();
    if (clean) window.sessionStorage.setItem(SESSION_TOKEN_KEY, clean);
    else window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

export interface RateLimitSnapshot {
  limit: number | null;
  remaining: number | null;
  resetAt: number | null;
}

export async function fetchRepositoryAnalysis(
  repository: string,
  options?: {
    signal?: AbortSignal;
    refresh?: boolean;
    onRateLimit?: (meta: RateLimitSnapshot) => void;
  },
): Promise<RepositoryAnalysis> {
  const name = parseRepositoryInput(repository);
  const token = getSessionGitHubToken();
  const basePath = `/api/analyze/${name.split("/").map(encodeURIComponent).join("/")}`;
  const url = options?.refresh ? `${basePath}?refresh=1` : basePath;
  const response = await fetch(url, {
    headers: token ? { "x-github-token": token } : undefined,
    signal: options?.signal,
  });

  if (options?.onRateLimit) {
    const limitRaw = Number(response.headers.get("x-ratelimit-limit"));
    const remainingRaw = Number(response.headers.get("x-ratelimit-remaining"));
    const resetRaw = Number(response.headers.get("x-ratelimit-reset"));
    if (
      response.headers.has("x-ratelimit-limit") ||
      response.headers.has("x-ratelimit-remaining")
    ) {
      options.onRateLimit({
        limit: Number.isFinite(limitRaw) && response.headers.has("x-ratelimit-limit") ? limitRaw : null,
        remaining:
          Number.isFinite(remainingRaw) && response.headers.has("x-ratelimit-remaining")
            ? remainingRaw
            : null,
        resetAt:
          Number.isFinite(resetRaw) && response.headers.has("x-ratelimit-reset")
            ? resetRaw * 1000
            : null,
      });
    }
  }

  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not load repository.");
  return result as RepositoryAnalysis;
}
