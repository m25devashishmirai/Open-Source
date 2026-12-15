import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

const API_BASE = "https://api.github.com";
const RETRIES = 2;
const REQUEST_DEADLINE_MS = 12_000;
const MAX_ETAG_ENTRIES = 120;
const requestTokenStore = new AsyncLocalStorage<string | undefined>();
const rateLimitStore = new AsyncLocalStorage<GitHubRateLimitMeta>();
const etagCache = new Map<string, { etag: string; data: unknown }>();

export function clearGitHubEtagCache(): void {
  etagCache.clear();
}

function recordRateLimit(meta: GitHubRateLimitMeta): void {
  const store = rateLimitStore.getStore();
  if (!store) return;
  if (meta.limit !== null) store.limit = meta.limit;
  if (meta.remaining !== null) store.remaining = meta.remaining;
  if (meta.resetAt !== null) store.resetAt = meta.resetAt;
}

export async function withRateLimitTracking<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; rateLimit: GitHubRateLimitMeta }> {
  const tracker: GitHubRateLimitMeta = { limit: null, remaining: null, resetAt: null };
  const result = await rateLimitStore.run(tracker, fn);
  return { result, rateLimit: tracker };
}

export function withGitHubToken<T>(token: string | undefined, fn: () => Promise<T>): Promise<T> {
  const clean = token?.trim();
  if (!clean) return fn();
  return requestTokenStore.run(clean, fn);
}

export function hasRequestGitHubToken(): boolean {
  return Boolean(requestTokenStore.getStore());
}

export function hasAnyGitHubToken(): boolean {
  return Boolean(requestTokenStore.getStore() ?? process.env.GITHUB_TOKEN?.trim());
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
    const etagKey = `${getRequestTokenScope()}::${path}`;
    const cachedEtag = etagCache.get(etagKey);
    let response: Response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(cachedEtag ? { "If-None-Match": cachedEtag.etag } : {}),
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
    recordRateLimit(rateLimit);
    const retryAfterHeader = response.headers.get("retry-after");
    const retrySeconds = retryAfterHeader !== null ? Number(retryAfterHeader) : NaN;
    const validRetrySeconds = Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds : null;

    if (response.status === 304 && cachedEtag) {
      etagCache.delete(etagKey);
      etagCache.set(etagKey, cachedEtag);
      return { kind: "ok", data: cachedEtag.data as T, rateLimit };
    }

    if (response.status === 204) {
      return { kind: "empty", rateLimit };
    }

    if (response.status === 202) {
      // Avoid polling pending GitHub stats endpoints aggressively
      const delay = validRetrySeconds ? Math.min(validRetrySeconds * 1000, 1_500) : backoffWithJitter(attempt);
      if (attempt === 0 && Date.now() + delay < deadline) {
        await wait(delay);
        continue;
      }
      return { kind: "pending", rateLimit };
    }

    if (response.ok) {
      const etag = response.headers.get("etag")?.trim();
      const saveEtag = (parsed: T) => {
        if (!etag) return;
        if (etagCache.has(etagKey)) {
          etagCache.delete(etagKey);
        } else if (etagCache.size >= MAX_ETAG_ENTRIES) {
          const oldest = etagCache.keys().next().value;
          if (oldest !== undefined) etagCache.delete(oldest);
        }
        etagCache.set(etagKey, { etag, data: parsed });
      };

      const rawText = typeof response.text === "function" ? await response.text() : undefined;
      if (rawText !== undefined) {
        if (!rawText.trim()) {
          return { kind: "empty", rateLimit };
        }
        try {
          const parsed = JSON.parse(rawText) as T;
          saveEtag(parsed);
          return { kind: "ok", data: parsed, rateLimit };
        } catch {
          throw new GitHubApiError("GitHub returned an invalid JSON response.", 502, null, "invalid");
        }
      }
      try {
        const parsed = (await response.json()) as T;
        saveEtag(parsed);
        return { kind: "ok", data: parsed, rateLimit };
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

export async function githubGraphQL<T>(
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const token = requestTokenStore.getStore() ?? process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    throw new GitHubApiError("GitHub GraphQL requires authentication.", 401, null, "auth");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(REQUEST_DEADLINE_MS),
      cache: "no-store",
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new GitHubApiError(
      isTimeout ? "GitHub GraphQL request timed out." : "Network error while contacting GitHub GraphQL.",
      isTimeout ? 504 : 503,
      null,
      isTimeout ? "timeout" : "network",
    );
  }

  recordRateLimit(parseRateLimitHeaders(response.headers));
  if (!response.ok) {
    if (response.status === 401) {
      throw new GitHubApiError("GitHub rejected this token (401).", 401, null, "auth");
    }
    if (response.status === 403 || response.status === 429) {
      throw new GitHubApiError("GitHub GraphQL rate limit reached.", response.status, null, "rate_limit");
    }
    throw new GitHubApiError("GitHub GraphQL request failed.", response.status, null, "upstream");
  }

  const json = (await response.json()) as {
    data?: T;
    errors?: { message: string; type?: string }[];
  };
  if (json.errors?.length) {
    const first = json.errors[0];
    const isCursorOrNotFound = /cursor|not_found/i.test(`${first.type ?? ""} ${first.message}`);
    throw new GitHubApiError(
      first.message || "GitHub GraphQL query error.",
      isCursorOrNotFound ? 400 : 502,
      null,
      isCursorOrNotFound ? "invalid" : "upstream",
    );
  }
  if (!json.data) {
    throw new GitHubApiError("GitHub GraphQL returned empty data.", 502, null, "invalid");
  }
  return json.data;
}
