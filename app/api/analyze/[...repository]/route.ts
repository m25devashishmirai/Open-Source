import { NextResponse } from "next/server";
import { getAnalysis } from "@/lib/cache/analysis";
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

export async function GET(
  request: Request,
  context: { params: Promise<{ repository: string[] }> },
) {
  try {
    const { repository: parts } = await context.params;
    const repository = parseRepositoryInput(parts.join("/"));
    const token = sanitizeTokenHeader(request.headers.get("x-github-token"));
    return NextResponse.json(await withGitHubToken(token, () => getAnalysis(repository)));
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message, status: error.status, retryAfter: error.retryAfter },
        { status: error.status },
      );
    }
    if (error instanceof Error && error.name === "ZodError") {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Repository analysis failed.", error instanceof Error ? error.name : "unknown");
    return NextResponse.json({ error: "Could not analyze this repository right now." }, { status: 502 });
  }
}
