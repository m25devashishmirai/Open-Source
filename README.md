# Pulse — Open-source project health

Pulse is a responsive GitHub repository dashboard for exploring project activity, issue response, contributors, releases, and a transparent health heuristic. It uses live public GitHub REST API data; no sample repository analytics are bundled into the interface.

## Features

- Search by `owner/repository` or a GitHub repository URL.
- Inspect stars, forks, language, creation date, weekly commits, issue and pull-request flow, sampled contributor activity, issue response and closure samples, and release history.
- Compare up to three repositories with a common KPI table and health-score chart.
- Switch between commit, issue, pull-request, and sampled contributor-activity trends.
- Switch the commit chart between 12, 26, and 52 available weeks.
- Light and dark themes, mobile navigation, recent local search history, and cache freshness.
- Optional MongoDB storage for metadata, analysis cache, and historical snapshots. In-memory cache is used when MongoDB is not configured.
- The health score gives each of six metrics a weighted 0–100 score, omits unavailable metrics, renormalizes available weights, and displays its completeness.

## Screenshots

Run the app and open `http://localhost:3000` to view the dashboard. Screenshots are intentionally not committed.

## Stack and architecture

- Next.js App Router, React, TypeScript, Tailwind CSS, Recharts, Lucide React
- Next.js Route Handlers with Zod input validation and the official GitHub REST API
- Mongoose models for repositories, snapshots, analytics cache, and search history
- Vitest for calculation, validation, caching, and GitHub client tests
- Playwright for mocked desktop and mobile end-to-end flows

```text
app/
  api/analyze/[...repository]/route.ts   # Analyze a validated public repository
  api/history/route.ts                   # Optional MongoDB search history
  globals.css
components/dashboard/                    # Responsive dashboard and visualizations
lib/analytics/                           # Time and summary calculations
lib/cache/                               # Stampede-safe memory + optional Mongo cache
lib/database/                            # Mongo connection
lib/github/                              # REST client and analysis normalization
lib/scoring/                             # Transparent health score
lib/validation/                          # Repository identifier and URL parsing
models/                                  # Mongoose schemas
tests/                                   # Deterministic unit tests
types/
```

## Getting started

Requirements: Node.js 20.9 or newer and npm.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first load the dashboard analyzes `facebook/react`; search for any other public repository in the search bar.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `GITHUB_TOKEN` | No | Optional server-side GitHub token. Increases REST API quota. Never sent to the browser. |
| `MONGODB_URI` | No | Optional MongoDB connection string. Without it, cache is in-memory and history is browser-local. |
| `REPOSITORY_CACHE_TTL` | No | Repository metadata cache in seconds (default `3600`). |
| `ANALYTICS_CACHE_TTL` | No | Analysis cache in seconds (default `1800`). |

Unauthenticated public requests work without configuration, with GitHub's lower anonymous API limit. Never commit `.env.local`.

## Development and tests

```bash
npm run dev
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
npm start
```

## API

`GET /api/analyze/{owner}/{repository}` returns normalized repository metadata, weekly commit activity, participation, sampled issues and comments, sampled pull requests, top contributors, releases, analysis time, and cache expiry/source. Invalid identifiers return 400; inaccessible repositories return 404; GitHub rate-limit and API errors retain their HTTP status with a safe message.

`GET /api/history` returns MongoDB-backed recent searches when MongoDB is configured. Without the database, the browser keeps a local-only list.

## Caching, rate limits, and reliability

- Metadata and analytics use separately configurable TTLs; the analysis result uses an in-memory cache with in-flight request coalescing.
- When MongoDB is configured, repository metadata, analytics cache entries with TTL expiry, snapshots, and search history are persisted.
- GitHub responses are requested server-side only. The client never receives the configured token.
- The API client applies request timeouts, reads rate-limit and `Retry-After` headers, and retries 429, exhausted-quota 403, and 5xx errors with bounded exponential backoff.
- Stats endpoints may return 202 while GitHub computes data. Those signals are marked unavailable rather than presented as zero activity.

## Analytics methodology and limitations

- **Health heuristic:** commit activity 20%, issue responsiveness 20%, issue resolution 15%, contributor activity 15%, release consistency 15%, community engagement 15%. Component scores are normalized to 0–100. Missing components are excluded and the remaining weights are renormalized. Confidence is the sum of available weights. This is not an official GitHub score.
- **Activity:** commit activity uses GitHub's weekly repository statistics; GitHub may return no data while asynchronously generating statistics. The period selector changes the displayed window, not the underlying API data. Monthly issue and pull-request flow is aggregated from their 100-item recent samples.
- **Issues:** up to the latest 100 updated issues are sampled. Pull requests are excluded from issue metrics. First response is the first available human issue comment after creation, excluding bot accounts and the issue author's own comments. Only the latest 100 repository issue comments are fetched, so first-response and unanswered counts can miss older replies. Missing timestamps are skipped. Closing-time statistics use sampled closed issues with valid timestamps.
- **Contributors:** GitHub's contributors endpoint returns a ranked top-contributor sample (up to 100), not the full contributor population. Monthly unique/new authors are derived from only the latest 100 commits, not a complete contributor-growth history.
- **Pull requests:** up to 100 recent pull requests are sampled; merged counts use `merged_at`.
- **Releases:** up to 100 latest releases are returned by GitHub. Drafts and prereleases are labeled separately; the health score's release recency uses published stable releases.
- MongoDB is optional; the default memory cache is process-local and is lost on restart. The implementation is designed for public repositories and does not fetch arbitrary user-provided URLs.

## Deployment

Deploy as a standard Next.js Node.js application. Configure `GITHUB_TOKEN` in the hosting provider's server-only environment variables; configure `MONGODB_URI` if persistent snapshots and cache are required. Do not expose secrets through `NEXT_PUBLIC_*`.
