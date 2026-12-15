import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

const API_BASE = "https://api.github.com";
const RETRIES = 2;
const REQUEST_DEADLINE_MS = 12_000;
const requestTokenStore = new AsyncLocalStorage<string | undefined>();

export function withGitHubToken<T>(token: string | undefined, fn: () => Promise<T>): Promise<T> {
  const clean = token?.trim();
  if (!clean) return fn();
  return requestTokenStore.run(clean, fn);
}

export function hasRequestGitHubToken(): boolean {
  return Boolean(requestTokenStore.getStore());
}

/**
 * Returns an isolated cache scope identifier without exposing the raw token.
 * Anonymous / server-token requests share "public"; user-token requests get a
 * one-way SHA-256 prefix so privileged responses never enter the shared public cache.
 */
export function getRequestTokenScope(): string {
  const token = requestTokenStore.getStore();
  if (!token) return "public";
  const digest = createHash("sha256").update(token).digest("hex").slice(0, 16);
  return `auth:${digest}`;
}

export interface GitHubRateLimitMeta {
  limit: number | null;
  remaining: number | null;
  resetAt: number | null;
}

export class GitHubApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryAfter: number | null = null,
    public readonly kind:
      | "rate_limit"
      | "secondary_rate_limit"
      | "auth"
      | "forbidden"
      | "not_found"
      | "empty"
      | "invalid"
      | "upstream"
      | "timeout"
      | "network" = "upstream",
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

export type GitHubFetchOutcome<T> =
  | { kind: "ok"; data: T; rateLimit: GitHubRateLimitMeta }
  | { kind: "pending"; rateLimit: GitHubRateLimitMeta }
  | { kind: "empty"; rateLimit: GitHubRateLimitMeta };

function parseRateLimitHeaders(headers: Headers): GitHubRateLimitMeta {
  const limitRaw = Number(headers.get("x-ratelimit-limit"));
  const remainingRaw = Number(headers.get("x-ratelimit-remaining"));
  const resetRaw = Number(headers.get("x-ratelimit-reset"));
  return {
    limit: Number.isFinite(limitRaw) && headers.has("x-ratelimit-limit") ? limitRaw : null,
    remaining: Number.isFinite(remainingRaw) && headers.has("x-ratelimit-remaining") ? remainingRaw : null,
    resetAt: Number.isFinite(resetRaw) && headers.has("x-ratelimit-reset") ? resetRaw * 1000 : null,
  };
}

function isPrimaryRateLimited(response: Response): boolean {
  return response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0";
}

function isSecondaryRateLimited(response: Response): boolean {
  return (
    response.status === 429 ||
    (response.status === 403 && response.headers.has("retry-after"))
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffWithJitter(attempt: number): number {
  const base = Math.min(400 * 2 ** attempt, 3_500);
  const jitter = Math.floor(Math.random() * 150);
  return base + jitter;
}

export async function githubRequestOutcome<T>(path: string): Promise<GitHubFetchOutcome<T>> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Invalid GitHub API path.");
  const deadline = Date.now() + REQUEST_DEADLINE_MS;

  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    const remainingBudgetMs = deadline - Date.now();
    if (remainingBudgetMs <= 0) {
      throw new GitHubApiError("GitHub request exceeded deadline.", 504, null, "timeout");
    }

    const token = requestTokenStore.getStore() ?? process.env.GITHUB_TOKEN;
    let response: Response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(Math.min(REQUEST_DEADLINE_MS, remainingBudgetMs)),
        cache: "no-store",
      });
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      if (!isTimeout && attempt < RETRIES) {
        const delay = backoffWithJitter(attempt);
        if (Date.now() + delay < deadline) {
          await wait(delay);
          continue;
        }
      }
      throw new GitHubApiError(
        isTimeout ? "GitHub request timed out." : "Network error while contacting GitHub.",
        isTimeout ? 504 : 503,
        null,
        isTimeout ? "timeout" : "network",
      );
    }

    const rateLimit = parseRateLimitHeaders(response.headers);
    const retryAfterHeader = response.headers.get("retry-after");
    const retrySeconds = retryAfterHeader !== null ? Number(retryAfterHeader) : NaN;
    const validRetrySeconds = Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds : null;

    if (response.status === 204) {
      return { kind: "empty", rateLimit };
    }

    if (response.status === 202) {
      const delay = validRetrySeconds ? validRetrySeconds * 1000 : backoffWithJitter(attempt);
      if (attempt < RETRIES && Date.now() + delay < deadline) {
        await wait(delay);
        continue;
      }
      return { kind: "pending", rateLimit };
    }

    if (response.ok) {
      const rawText = typeof response.text === "function" ? await response.text() : undefined;
      if (rawText !== undefined) {
        if (!rawText.trim()) {
          return { kind: "empty", rateLimit };
        }
        try {
          return { kind: "ok", data: JSON.parse(rawText) as T, rateLimit };
        } catch {
          throw new GitHubApiError("GitHub returned an invalid JSON response.", 502, null, "invalid");
        }
      }
      try {
        return { kind: "ok", data: (await response.json()) as T, rateLimit };
      } catch {
        throw new GitHubApiError("GitHub returned an invalid JSON response.", 502, null, "invalid");
      }
    }

    const primaryLimited = isPrimaryRateLimited(response);
    const secondaryLimited = isSecondaryRateLimited(response);
    const retryable = secondaryLimited || primaryLimited || response.status >= 500;

    if (retryable && attempt < RETRIES) {
      const delay = validRetrySeconds ? validRetrySeconds * 1000 : backoffWithJitter(attempt);
      if (Date.now() + delay < deadline) {
        await wait(delay);
        continue;
      }
    }

    const status = response.status;
    if (status === 400) {
      throw new GitHubApiError("Invalid GitHub API request.", 400, validRetrySeconds, "invalid");
    }
    if (status === 401) {
      throw new GitHubApiError(
        "GitHub rejected this token (401). Check or clear your session token.",
        401,
        validRetrySeconds,
        "auth",
      );
    }
    if (status === 403) {
      if (primaryLimited) {
        throw new GitHubApiError(
          "GitHub API rate limit reached. Try again later or add a session GitHub token.",
          403,
          validRetrySeconds,
          "rate_limit",
        );
      }
      if (secondaryLimited) {
        throw new GitHubApiError(
          "GitHub secondary rate limit reached. Try again shortly.",
          403,
          validRetrySeconds,
          "secondary_rate_limit",
        );
      }
      throw new GitHubApiError("GitHub denied this request.", 403, validRetrySeconds, "forbidden");
    }
    if (status === 404) {
      throw new GitHubApiError(
        "Repository not found or it is not publicly accessible.",
        404,
        validRetrySeconds,
        "not_found",
      );
    }
    if (status === 409) {
      throw new GitHubApiError(
        "Repository is empty or has no commit history yet.",
        409,
        validRetrySeconds,
        "empty",
      );
    }
    if (status === 422) {
      throw new GitHubApiError(
        "GitHub could not process this repository request.",
        422,
        validRetrySeconds,
        "invalid",
      );
    }
    if (status === 429) {
      throw new GitHubApiError(
        "GitHub is temporarily rate limiting requests.",
        429,
        validRetrySeconds,
        "secondary_rate_limit",
      );
    }
    throw new GitHubApiError(
      status >= 500 ? "GitHub is temporarily unavailable." : "GitHub request failed.",
      status,
      validRetrySeconds,
      "upstream",
    );
  }

  throw new GitHubApiError("GitHub request failed after retries.", 503, null, "upstream");
}

export async function githubRequest<T>(path: string): Promise<T> {
  const outcome = await githubRequestOutcome<T>(path);
  if (outcome.kind === "pending") {
    throw new GitHubApiError("GitHub is still preparing statistics for this endpoint.", 202, null, "upstream");
  }
  if (outcome.kind === "empty") {
    throw new GitHubApiError("GitHub returned no content for this endpoint.", 204, null, "empty");
  }
  return outcome.data;
}

export type GitHubPaginateOutcome<T> =
  | { kind: "ok"; data: T[] }
  | { kind: "empty"; data: T[] }
  | { kind: "pending"; data: T[] };

export async function githubPaginateOutcome<T>(
  path: string,
  maxPages = 1,
  perPage = 100,
): Promise<GitHubPaginateOutcome<T>> {
  const rows: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const separator = path.includes("?") ? "&" : "?";
    const outcome = await githubRequestOutcome<T[]>(
      `${path}${separator}per_page=${perPage}&page=${page}`,
    );
    if (outcome.kind === "pending") {
      return { kind: "pending", data: rows };
    }
    if (outcome.kind === "empty") {
      return rows.length > 0 ? { kind: "ok", data: rows } : { kind: "empty", data: [] };
    }
    if (!Array.isArray(outcome.data)) {
      throw new GitHubApiError("GitHub returned an unexpected non-array response.", 502, null, "invalid");
    }
    rows.push(...outcome.data);
    if (outcome.data.length < perPage) break;
  }
  return { kind: "ok", data: rows };
}

export async function githubPaginate<T>(
  path: string,
  maxPages = 1,
  perPage = 100,
): Promise<T[]> {
  const outcome = await githubPaginateOutcome<T>(path, maxPages, perPage);
  if (outcome.kind === "pending") {
    throw new GitHubApiError("GitHub is still preparing statistics for this endpoint.", 202, null, "upstream");
  }
  return outcome.data;
}
