import { AsyncLocalStorage } from "node:async_hooks";

const API_BASE = "https://api.github.com";
const RETRIES = 2;
const requestTokenStore = new AsyncLocalStorage<string | undefined>();

export function withGitHubToken<T>(token: string | undefined, fn: () => Promise<T>): Promise<T> {
  const clean = token?.trim();
  if (!clean) return fn();
  return requestTokenStore.run(clean, fn);
}

export class GitHubApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

function isRateLimited(response: Response): boolean {
  return response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0";
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function githubRequest<T>(path: string): Promise<T> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Invalid GitHub API path.");
  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    const token = requestTokenStore.getStore() ?? process.env.GITHUB_TOKEN;
    const response = await fetch(`${API_BASE}${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });

    if (response.ok) return (await response.json()) as T;
    const retrySeconds = Number(response.headers.get("retry-after"));
    const retryable = response.status === 429 || isRateLimited(response) || response.status >= 500;
    if (retryable && attempt < RETRIES) {
      const delay = Number.isFinite(retrySeconds) && retrySeconds > 0
        ? retrySeconds * 1000
        : Math.min(500 * 2 ** attempt, 4_000);
      await wait(delay);
      continue;
    }

    const status = response.status;
    const messages: Record<number, string> = {
      401: "GitHub rejected this token (401). Check or clear your session token.",
      403: isRateLimited(response)
        ? "GitHub API rate limit reached. Try again later or add a session GitHub token."
        : "GitHub denied this request.",
      404: "Repository not found or it is not publicly accessible.",
      422: "GitHub could not process this repository request.",
      429: "GitHub is temporarily rate limiting requests.",
    };
    throw new GitHubApiError(messages[status] ?? (status >= 500 ? "GitHub is temporarily unavailable." : "GitHub request failed."), status, Number.isFinite(retrySeconds) ? retrySeconds : null);
  }
  throw new GitHubApiError("GitHub request failed after retries.", 503);
}

export async function githubPaginate<T>(
  path: string,
  maxPages = 1,
  perPage = 100,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const separator = path.includes("?") ? "&" : "?";
    const result = await githubRequest<T[]>(
      `${path}${separator}per_page=${perPage}&page=${page}`,
    );
    rows.push(...result);
    if (result.length < perPage) break;
  }
  return rows;
}
