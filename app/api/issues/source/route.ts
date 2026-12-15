import { NextResponse } from "next/server";
import { z } from "zod";
import { withGitHubToken, withRateLimitTracking } from "@/lib/github/client";
import {
  buildIssueResponseHeaders,
  handleIssueRouteError,
  sanitizeTokenHeader,
} from "@/lib/github/issues-route-helpers";
import { getIssueSourceContext } from "@/lib/github/source";
import { parseRepositoryInput } from "@/lib/validation/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SourceRequestSchema = z.object({
  repository: z.string().min(3).max(140),
  issueText: z.string().min(1).max(6000),
  linkedPullNumbers: z.array(z.coerce.number().int().positive()).max(5).optional().default([]),
});

export async function POST(request: Request) {
  try {
    const raw = await request.json();
    const parsed = SourceRequestSchema.parse(raw);
    const repository = parseRepositoryInput(parsed.repository);
    const token = sanitizeTokenHeader(request.headers.get("x-github-token"));

    const { result, rateLimit } = await withRateLimitTracking(() =>
      withGitHubToken(token, () =>
        getIssueSourceContext({
          repository,
          issueText: parsed.issueText,
          linkedPullNumbers: parsed.linkedPullNumbers,
        }),
      ),
    );

    return NextResponse.json(result, {
      headers: buildIssueResponseHeaders(result.cacheSource, rateLimit),
    });
  } catch (error) {
    return handleIssueRouteError(error, "Could not retrieve repository source files right now.");
  }
}
