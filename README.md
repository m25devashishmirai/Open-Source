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
| `MONGODB_URI` | No | Optional MongoDB connection string for persistent cache, search history, and historical snapshots. |
| `REPOSITORY_CACHE_TTL` | No | Repository metadata cache in seconds (default `3600`). |
| `ANALYTICS_CACHE_TTL` | No | Analysis cache in seconds (default `1800`). |

Unauthenticated public API requests work without configuration, subject to GitHub's lower anonymous rate limit. Never commit `.env.local`.

## Shareable reports

Pulse serializes a report as query parameters, for example:

```text
/?repo=facebook/react&compare=vercel/next.js&period=26
```

Opening the link loads the selected primary repository, comparison, and commit period. Share links validate repository identifiers, deduplicate repository names without regard to case, and include at most three repositories total. The supported period values are 12, 26, and 52 weeks. Browser Back and Forward restore earlier report selections. Use **Copy report link** in the comparison panel to share the current view.

## Development and tests

```bash
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Pull requests run the same checks in GitHub Actions, with Chromium installed for Playwright. The test suite uses mocked GitHub responses and requires neither a GitHub token nor MongoDB.

## API

`GET /api/analyze/{owner}/{repository}` returns normalized repository metadata, weekly commit activity, sampled issues and their first-response outcomes, sampled pull requests, top contributors, releases, analysis time, and cache expiry/source. Invalid identifiers return 400; inaccessible repositories return 404; GitHub rate-limit and API errors retain their HTTP status with a safe message.

`GET /api/history` returns MongoDB-backed recent searches when configured. `GET /api/history?repo={owner}/{repository}` returns up to 24 chronological responsiveness snapshots; without MongoDB, it returns an empty history and `persistent: false`.

## Caching, rate limits, and reliability

- Metadata and analytics use separately configurable TTLs; memory cache requests are coalesced to avoid duplicate concurrent work.
- MongoDB, when configured, stores repository metadata, expiring analysis cache entries, snapshots, and search history.
- GitHub responses are requested server-side only. The API client applies request timeouts, reads rate-limit and `Retry-After` headers, and retries 429, exhausted-quota 403, and 5xx responses with bounded exponential backoff.
- Stats endpoints may return no data while GitHub computes statistics. Unavailable signals remain missing rather than being presented as zero activity.

## Analytics methodology and limitations

- **Health heuristic:** commit activity 20%, issue responsiveness 20%, issue resolution 15%, contributor activity 15%, release recency 15%, and community engagement 15%. Component scores are normalized to 0–100. Missing components are excluded and remaining weights are renormalized. **Metric coverage** is the sum of the weights for metrics with available data. Release recency measures time since the latest published stable release. This is not an official GitHub score.
- **Activity:** commit activity uses GitHub's weekly repository statistics; GitHub may return no data while asynchronously generating statistics. The period selector changes the displayed window, not the underlying API data. Monthly issue and pull-request flow is aggregated from recent API samples.
- **Issue responses:** up to the latest 100 updated issues are sampled for issue status and closure times. First-response analysis checks up to 10 of those issues individually, with at most four concurrent requests and one 100-comment page per issue (10 page requests maximum before client retries). Comments are requested oldest-first; the first valid human reply excludes the issue author, bot accounts, and pull requests. A short page with no qualifying reply confirms no reply; a full page or failed request has incomplete coverage and is never counted as unanswered. Median and average response times use only observed qualifying replies and show their count. Missing or invalid timestamps are not converted to zero. This is a bounded sample, not an exhaustive issue history.
- **Historical responsiveness:** with MongoDB enabled, each fresh analysis saves a snapshot. The dashboard reads at most 24 snapshots ordered by observation time. Previous snapshots are labeled as using the old repository-wide comment method; compare across that methodology boundary with caution. Missing metrics remain absent. Without MongoDB or saved snapshots, the chart displays a concise empty state.
- **Contributors:** GitHub's contributors endpoint returns a ranked top-contributor sample (up to 100), not the full contributor population. Monthly unique/new authors are derived from only the latest 100 commits, not a complete contributor-growth history.
- **Pull requests:** up to 100 recent pull requests are sampled; merged counts use `merged_at`.
- **Releases:** up to 100 latest releases are returned by GitHub. Drafts and prereleases are labeled separately; release recency uses published stable releases.
- MongoDB is optional; the default memory cache is process-local and is lost on restart. The implementation is designed for public repositories and does not fetch arbitrary user-provided URLs.

## Deployment

Deploy as a standard Next.js Node.js application. Configure `GITHUB_TOKEN` in the hosting provider's server-only environment variables; configure `MONGODB_URI` to enable persistent snapshots and cache. Do not expose secrets through `NEXT_PUBLIC_*`.
