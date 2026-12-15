import { NextResponse } from "next/server";
import { getSystemArchitecture } from "@/lib/architecture/analyzer";
import { GitHubApiError, withGitHubToken } from "@/lib/github/client";
import { parseRepositoryInput } from "@/lib/validation/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sanitizeTokenHeader(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 255 || /[\r\n\s]/.test(trimmed)) return undefined;
  return trimmed;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const repoParam = url.searchParams.get("repo") ?? "";
    const repository = parseRepositoryInput(repoParam);
    const branch = url.searchParams.get("branch")?.trim() || undefined;
    const forceRefresh = url.searchParams.get("refresh") === "1";
    const skipAi = url.searchParams.get("skipAi") === "1";
    const token = sanitizeTokenHeader(request.headers.get("x-github-token"));

    const data = await withGitHubToken(token, () =>
      getSystemArchitecture({
        repository,
        branchHint: branch,
        forceRefresh,
        skipAi,
        signal: request.signal,
      }),
    );

    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message, status: error.status, retryAfter: error.retryAfter },
        { status: error.status },
      );
    }
    if (error instanceof Error && error.name === "ZodError") {
      return NextResponse.json({ error: "Invalid repository parameter." }, { status: 400 });
    }
    console.error("System architecture analysis failed.", error instanceof Error ? error.name : "unknown");
    return NextResponse.json(
      { error: "Could not analyze repository architecture right now." },
      { status: 502 },
    );
  }
}
