import { NextResponse } from "next/server";
import { GitHubApiError, type GitHubRateLimitMeta } from "@/lib/github/client";

export function sanitizeTokenHeader(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 255 || /[\r\n\s]/.test(trimmed)) return undefined;
  return trimmed;
}

export function buildIssueResponseHeaders(
  cacheSource: "fresh" | "memory",
  rateLimit: GitHubRateLimitMeta,
): Record<string, string> {
  const headers: Record<string, string> = {
    "x-pulse-cache": cacheSource,
  };
  if (rateLimit.limit !== null) headers["x-ratelimit-limit"] = String(rateLimit.limit);
  if (rateLimit.remaining !== null) headers["x-ratelimit-remaining"] = String(rateLimit.remaining);
  if (rateLimit.resetAt !== null) {
    headers["x-ratelimit-reset"] = String(Math.floor(rateLimit.resetAt / 1000));
  }
  return headers;
}

export function handleIssueRouteError(error: unknown, fallbackMessage: string): NextResponse {
  if (error instanceof GitHubApiError) {
    return NextResponse.json(
      { error: error.message, status: error.status, retryAfter: error.retryAfter, kind: error.kind },
      {
        status: error.status,
        headers: error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined,
      },
    );
  }
  if (error instanceof Error && error.name === "ZodError") {
    return NextResponse.json(
      { error: "Invalid request parameters. Check the repository name, issue number, and filters." },
      { status: 400 },
    );
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 502 });
}
