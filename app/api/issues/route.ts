import { NextResponse } from "next/server";
import { z } from "zod";
import { withGitHubToken, withRateLimitTracking } from "@/lib/github/client";
import { getIssuesList } from "@/lib/github/issues";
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
  state: z.enum(["open", "closed", "all"]).optional().default("open"),
  sort: z.enum(["created", "updated", "comments"]).optional().default("created"),
  direction: z.enum(["desc", "asc"]).optional().default("desc"),
  page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
  cursor: z.string().max(240).optional(),
  perPage: z
    .coerce
    .number()
    .int()
    .refine((v): v is 25 | 50 | 100 => v === 25 || v === 50 || v === 100)
    .optional()
    .default(25),
  q: z.string().max(200).optional(),
  labels: z.string().max(300).optional(),
  assignment: z.enum(["all", "assigned", "unassigned"]).optional().default("all"),
  author: z.string().max(60).optional(),
  assignee: z.string().max(60).optional(),
  created: z.string().max(30).optional(),
  updated: z.string().max(30).optional(),
  refresh: z.string().optional(),
});

export async function GET(request: Request) {
  try {
    const sp = new URL(request.url).searchParams;
    const parsed = QuerySchema.parse(Object.fromEntries(sp.entries()));
    const repository = parseRepositoryInput(parsed.repo);
    const token = sanitizeTokenHeader(request.headers.get("x-github-token"));
    const labels = parsed.labels
      ? parsed.labels.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6)
      : [];

    const { result, rateLimit } = await withRateLimitTracking(() =>
      withGitHubToken(token, () =>
        getIssuesList({
          repository,
          state: parsed.state,
          sort: parsed.sort,
          direction: parsed.direction,
          page: parsed.page,
          cursor: parsed.cursor,
          perPage: parsed.perPage,
          q: parsed.q,
          labels,
          assignment: parsed.assignment,
          author: parsed.author,
          assignee: parsed.assignee,
          createdAfter: parsed.created,
          updatedAfter: parsed.updated,
          forceRefresh: parsed.refresh === "1",
        }),
      ),
    );

    return NextResponse.json(result, {
      headers: buildIssueResponseHeaders(result.cacheSource, rateLimit),
    });
  } catch (error) {
    return handleIssueRouteError(error, "Could not load repository issues right now.");
  }
}
