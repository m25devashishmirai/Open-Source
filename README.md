# Pulse — How quickly does an open-source project respond to contributors?

Pulse is a GitHub repository health dashboard that turns public project activity, issue response, contributors, and releases into a transparent, sampled report. It uses live public GitHub REST API data; repository analytics are never fabricated.

![Pulse comparing two public repositories with live GitHub data](docs/images/comparison.png)

*Live two-repository comparison captured from the running dashboard; metrics come from public GitHub API responses.*

> **Try Pulse locally:** follow the quick start below, then open [http://localhost:3000](http://localhost:3000). **Live demo URL:** not yet available; deploying a public demo is a remaining task.

## What Pulse shows

- Search by `owner/repository` or a GitHub repository URL.
- Repository metadata, stars, forks, watchers, language, license, and creation date.
- Commit activity for 12, 26, or 52 weeks, plus sampled issue, pull-request, and contributor trends.
- Issue first-response and closing-time medians and averages, observed replies, response coverage outcomes, and open/closed distribution.
- Top contributors, release history, prerelease/draft status, and a weighted health heuristic.
- Side-by-side comparison of up to three repositories, including metric coverage.
- Shareable report links that preserve the primary repository, comparison repositories, and selected commit period.
- An optional historical median first-response chart backed by MongoDB snapshots.
- Light/dark themes, responsive mobile navigation, recent local search history, and cache freshness.

## Architecture

- Next.js App Router, React, TypeScript, Tailwind CSS, Recharts, and Lucide React.
- Next.js Route Handlers, Zod input validation, and server-side GitHub REST API requests.
- Mongoose models for repositories, snapshots, analytics cache, and search history. MongoDB is optional; the application remains usable with a process-local cache.
- Vitest unit tests and deterministic Playwright browser tests.

```text
app/
  api/analyze/[...repository]/route.ts   # Analyze validated public repositories
  api/history/route.ts                   # Optional saved responsiveness history
components/dashboard/                    # Responsive dashboard and visualizations
lib/analytics/                            # Time and summary calculations
lib/cache/                                # Memory cache, Mongo persistence, history
lib/database/                             # Optional MongoDB connection
lib/github/                               # REST client and analysis normalization
lib/scoring/                              # Weighted health score
lib/validation/                           # Repository and report URL parsing
models/                                   # Mongoose schemas
tests/                                    # Deterministic unit tests
e2e/                                      # Mocked Playwright flows
docs/images/                              # Project screenshots
```

## Quick start

Requirements: Node.js 20.9 or newer and npm.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). By default Pulse analyzes `facebook/react`; search for another public repository or use a shared report link.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `GITHUB_TOKEN` | No | Optional server-only GitHub token to increase API quota. Never sent to the browser. |
| `REPOSITORY_CACHE_TTL` | No | Repository metadata cache in seconds (default `3600`). |
| `ANALYTICS_CACHE_TTL` | No | Complete analysis cache in seconds (default `1800`). |
| `MEMORY_CACHE_MAX_ENTRIES` | No | Maximum bounded entries in the server-side in-memory LRU cache (default `120`). |
| `GEMINI_API_KEY` | No | Optional server-only Google Gemini API key for Pulse AI external reasoning (`gemini-3.8-flash`). Never sent to the browser. |
| `PULSE_AI_PROVIDER` | No | External AI provider identifier (default `gemini`). |
| `PULSE_AI_MODEL` | No | Primary model ID for the configured external AI provider (default `gemini-3.8-flash`). |
| `PULSE_AI_FALLBACK_MODEL` | No | Secondary Flash-Lite failover model ID used when the primary model returns temporary `503` errors (default `gemini-3.5-flash-lite`). |

Pulse runs completely database-free with zero database setup required. Unauthenticated public API requests work without configuration, subject to GitHub's lower anonymous rate limit. Never commit `.env.local`.

## Shareable reports

Pulse serializes a report as query parameters, for example:

```text
/dashboard?repo=facebook/react&compare=vercel/next.js&period=26
```

Opening the link loads the selected primary repository, comparison, and commit period. Share links validate repository identifiers, deduplicate repository names without regard to case, and include at most three repositories total. The supported period values are 12, 26, and 52 weeks. Browser Back and Forward restore earlier report selections. Use **Copy link** in the comparison workspace to share the current view.

## Development and tests

```bash
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Pull requests run the same checks in GitHub Actions, with Chromium installed for Playwright. The test suite uses mocked GitHub responses and requires no GitHub token or database.

## API

`GET /api/analyze/{owner}/{repository}` returns normalized repository metadata, weekly commit activity, sampled issues and their first-response outcomes, sampled pull requests, top contributors, releases, analysis time, and cache expiry/source (`"fresh"` or `"memory"`). Invalid identifiers return 400; inaccessible or private repositories return 403/404; GitHub rate-limit and API errors retain their HTTP status with a safe message.

`POST /api/assistant` streams SSE responses for repository-scoped questions using the configured server-side external AI provider (Google Gemini `gemini-3.8-flash` via `@google/genai` by default), with per-IP rate limiting (`20 req/min`) and report-context validation. When `GEMINI_API_KEY` is unset, Pulse AI automatically falls back to browser `LanguageModel` (if available) and deterministic decision/report intelligence.

## Caching, rate limits, and reliability

- Metadata and analytics use bounded server-side in-memory LRU caching with configurable TTLs (`3600s` metadata, `1800s` complete analysis, `90s` partial analysis, `45s` pending GitHub statistics). Concurrent requests are coalesced to avoid duplicate work, and cache clears prevent stale in-flight writes.
- In-memory caching is best-effort and process/instance-local in serverless environments; cold starts safely fall back to the GitHub REST API.
- Public repository visibility (`private === false`) is enforced on the server before caching or running analytics.
- GitHub responses are requested server-side only. The API client applies request deadlines, handles HTTP `202` pending stats and `204` empty bodies cleanly, reads `X-RateLimit-*` and `Retry-After` headers, and retries transient `429`/`5xx` failures with bounded exponential backoff and jitter.
- User preferences (theme, sidebar state, recent repositories up to 10 items, and custom cursor toggle) are stored locally in the browser; optional user GitHub tokens are kept in tab-scoped `sessionStorage` only.
- Pulse AI runs on-device (using Chrome's `LanguageModel` API where available with instant deterministic report fallbacks) and requires no external AI API keys.

## Analytics methodology and limitations

- **Health heuristic:** commit activity 20%, issue responsiveness 20%, issue resolution 15%, contributor activity 15%, release recency 15%, and community engagement 15%. Component scores are normalized to 0–100. Missing components are excluded and remaining weights are renormalized. **Metric coverage** is the sum of the weights for metrics with available data. Release recency measures time since the latest published stable release. This is not an official GitHub score.
- **Activity:** commit activity uses GitHub's weekly repository statistics; GitHub may return HTTP 202 while asynchronously generating statistics. Pending or unavailable signals remain missing rather than being presented as zero activity. The period selector changes the displayed window, not the underlying API data.
- **Issue responses:** up to the latest 100 updated issues are sampled for issue status and closure times. First-response analysis checks up to 10 of those issues individually, with at most four concurrent requests and one 100-comment page per issue. Comments are requested oldest-first; the first valid human reply excludes the issue author, bot accounts, and pull requests. Missing or invalid timestamps are not converted to zero.
- **Contributors:** GitHub's contributors endpoint returns a ranked top-contributor sample (up to 100), not the full contributor population.
- **Pull requests:** up to 100 recent pull requests are sampled; merged counts use `merged_at`.
- **Releases:** up to 100 latest releases are returned by GitHub. Drafts and prereleases are labeled separately; release recency uses published stable releases.

## Deployment

Deploy to Vercel or any standard Node.js host with zero database configuration. Optionally configure `GITHUB_TOKEN` in server-only environment variables to increase the GitHub API rate limit. Do not expose secrets through `NEXT_PUBLIC_*`.
