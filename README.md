# Pulse — GitHub Repository Intelligence

[Live Demo](https://open-source-wheat.vercel.app/) · [Source Code](https://github.com/m25devashishmirai/Open-Source)

## Product Overview

Pulse helps developers evaluate public GitHub repositories, understand how their code is organized, and find a practical place to contribute. Enter a repository URL to see its health report, explore its architecture, browse issues, or ask Pulse AI a question about the project.

## Problem Statement

New contributors often have to switch between a project’s README, source tree, issues, pull requests, and releases to answer basic questions. Is the project active? How quickly do maintainers respond? Which part of the code should I read first? Pulse brings that information into one workspace and shows how much data supports its health score.

## Startup Inspiration and Funding Reference

[DeepWiki](https://deepwiki.com/) by Cognition is a reference for repository documentation and codebase Q&A. [GitDiagram](https://github.com/ahmedkhaleel2004/gitdiagram) is an open-source reference for interactive architecture diagrams with links to source files. Pulse combines those ideas with repository health reports, side-by-side comparisons, and issue exploration.

In September 2025, Cognition announced that it had raised **more than US$400 million** at a **US$10.2 billion post-money valuation**. This funding reference applies to Cognition. [Funding announcement](https://www.lw.com/en/news/latham-watkins-advises-cognition-ai-in-us400-million-fundraise)

## Source Repository and License

The Pulse source is available in the public [m25devashishmirai/Open-Source](https://github.com/m25devashishmirai/Open-Source) repository. A project license has yet to be confirmed.

## Features

| Feature | What it does |
|---|---|
| Repository health | Shows activity, issue responsiveness, contributor activity, release recency, and coverage behind the weighted score. |
| Repository comparison | Compares up to three projects and supports shareable report links. |
| Architecture explorer | Shows an interactive system diagram, dependency view, 3D explorer, and source file browser. |
| Issue explorer | Browses open and closed issues with search, filters, and issue details. |
| Pulse AI | Answers repository questions, explains selected issues, and drafts proposed fixes and regression tests when source context is available. |

## Screenshot

![Pulse comparing two public repositories side by side](docs/images/comparison.png)

*Repository comparison showing health scores, metric coverage, and activity.*

## Technology Stack

| Layer | Technologies |
|---|---|
| Web application | Next.js App Router, React, TypeScript, Tailwind CSS |
| Data and validation | GitHub REST and GraphQL APIs, Zod |
| Charts and diagrams | Recharts, React Flow, ELK.js |
| AI | Google Gemini via `@google/genai` |
| Caching | Bounded in-memory cache |
| Testing and deployment | Vitest, Playwright, GitHub Actions, Vercel |

## AI Implementation

Pulse answers straightforward metric questions directly from the loaded repository report. For questions that need reasoning, it builds context from the relevant report, selected issue, architecture data, or source excerpts. The server calls Gemini and streams the answer to the interface using Server-Sent Events.

Pulse supports a configurable primary Gemini model and a secondary model for transient provider failures. Basic mode can answer some questions from the available report when external generation is unavailable. Proposed fixes and tests require review and validation against the target repository before use.

## Installation

Use Node.js 22, which matches the GitHub Actions environment.

```bash
git clone https://github.com/m25devashishmirai/Open-Source.git
cd Open-Source
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and enter a public GitHub repository URL.

| Environment variable | Purpose |
|---|---|
| `GITHUB_TOKEN` | Optional server-side token for higher GitHub API limits. |
| `GEMINI_API_KEY` | Enables server-side Gemini generation. |
| `PULSE_AI_PROVIDER` | Selects the AI provider. The example configuration uses `gemini`. |
| `PULSE_AI_MODEL` | Overrides the primary Gemini model. |
| `PULSE_AI_FALLBACK_MODEL` | Overrides the secondary Gemini model. |

Pulse runs without database setup. Keep credentials in `.env.local` or server-side deployment settings.

## Live Deployment

Try [Pulse on Vercel](https://open-source-wheat.vercel.app/). Start with `facebook/react` or `vercel/next.js` to explore a report, open the architecture diagram, and ask Pulse AI about an issue.

## Future Scope

- Validate generated patches and regression tests in an isolated build environment.
- Improve architecture entry-point detection using package manifests and source evidence.
- Improve Basic mode so comparison answers use all loaded reports.
- Show stronger evidence links and uncertainty indicators in issue explanations and fix suggestions.
