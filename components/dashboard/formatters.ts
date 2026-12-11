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

export async function fetchRepositoryAnalysis(repository: string): Promise<RepositoryAnalysis> {
  const name = parseRepositoryInput(repository);
  const response = await fetch(
    `/api/analyze/${name.split("/").map(encodeURIComponent).join("/")}`,
  );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not load repository.");
  return result as RepositoryAnalysis;
}
