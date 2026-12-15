import { NextResponse } from "next/server";
import { z } from "zod";
import { withGitHubToken, withRateLimitTracking } from "@/lib/github/client";
import { getIssueComments } from "@/lib/github/issues";
import {
  buildIssueResponseHeaders,
  handleIssueRouteError,
  sanitizeTokenHeader,
} from "@/lib/github/issues-route-helpers";
import { parseRepositoryInput } from "@/lib/validation/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  repo: z.string().min(3).max(140),
  number: z.coerce.number().int().min(1).max(10_000_000),
  page: z.coerce.number().int().min(1).max(100).optional().default(1),
  perPage: z.coerce.number().int().min(10).max(100).optional().default(30),
  total: z.coerce.number().int().min(0).optional(),
  refresh: z.string().optional(),
});

export async function GET(request: Request) {
  try {
    const sp = new URL(request.url).searchParams;
    const parsed = QuerySchema.parse(Object.fromEntries(sp.entries()));
    const repository = parseRepositoryInput(parsed.repo);
    const token = sanitizeTokenHeader(request.headers.get("x-github-token"));

    const { result, rateLimit } = await withRateLimitTracking(() =>
      withGitHubToken(token, () =>
        getIssueComments(repository, parsed.number, {
          page: parsed.page,
          perPage: parsed.perPage,
          totalComments: parsed.total,
          forceRefresh: parsed.refresh === "1",
        }),
      ),
    );

    return NextResponse.json(result, {
      headers: buildIssueResponseHeaders(result.cacheSource, rateLimit),
    });
  } catch (error) {
    return handleIssueRouteError(error, "Could not load issue comments right now.");
  }
}
