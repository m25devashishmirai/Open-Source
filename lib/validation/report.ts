import { parseRepositoryInput } from "@/lib/validation/repository";

export const reportPeriods = [12, 26, 52] as const;
export type ReportPeriod = (typeof reportPeriods)[number];

export interface ReportSelection {
  repository: string;
  comparisons: string[];
  period: ReportPeriod;
  specified: boolean;
}

export function parseReportSearch(search: string): ReportSelection {
  const params = new URLSearchParams(search);
  const specified = ["repo", "compare", "period"].some((key) => params.has(key));
  let repository = "facebook/react";
  try {
    repository = parseRepositoryInput(params.get("repo") ?? repository);
  } catch {
    // Invalid shared repository values fall back to the dashboard default.
  }

  const comparisons: string[] = [];
  const seen = new Set([repository.toLowerCase()]);
  for (const candidate of (params.get("compare") ?? "").split(",")) {
    try {
      const name = parseRepositoryInput(candidate);
      const key = name.toLowerCase();
      if (!seen.has(key) && seen.size < 3) {
        seen.add(key);
        comparisons.push(name);
      }
    } catch {
      continue;
    }
  }

  const rawPeriod = Number(params.get("period"));
  const period = reportPeriods.includes(rawPeriod as ReportPeriod)
    ? (rawPeriod as ReportPeriod)
    : 12;
  return { repository, comparisons, period, specified };
}

export function createReportUrl(
  repository: string,
  comparisons: string[],
  period: ReportPeriod,
): string {
  const params = new URLSearchParams();
  const primary = parseRepositoryInput(repository);
  params.set("repo", primary);
  const seen = new Set([primary.toLowerCase()]);
  const distinct: string[] = [];
  for (const candidate of comparisons) {
    const name = parseRepositoryInput(candidate);
    if (!seen.has(name.toLowerCase()) && distinct.length < 2) {
      seen.add(name.toLowerCase());
      distinct.push(name);
    }
  }
  if (distinct.length) params.set("compare", distinct.join(","));
  params.set("period", String(period));
  return `/?${params.toString()}`;
}
