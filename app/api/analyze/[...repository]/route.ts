import { NextResponse } from "next/server";
import { getAnalysis } from "@/lib/cache/analysis";
import { GitHubApiError } from "@/lib/github/client";
import { parseRepositoryInput } from "@/lib/validation/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ repository: string[] }> },
) {
  try {
    const { repository: parts } = await context.params;
    const repository = parseRepositoryInput(parts.join("/"));
    return NextResponse.json(await getAnalysis(repository));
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
