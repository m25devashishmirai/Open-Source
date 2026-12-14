import { expect, test } from "@playwright/test";
import type { RepositoryAnalysis } from "../types";

function fixture(repository: string): RepositoryAnalysis {
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index, 1));
    return month.toISOString().slice(0, 7);
  });
  return {
    repository: {
      id: repository === "facebook/react" ? 1 : 2,
      name: repository.split("/")[1],
      full_name: repository,
      html_url: `https://github.com/${repository}`,
      description: "A public project for deterministic browser testing.",
      stargazers_count: 12000,
      forks_count: 800,
      watchers_count: 300,
      open_issues_count: 14,
      language: "TypeScript",
      license: { name: "MIT License", spdx_id: "MIT" },
      created_at: "2018-01-01T00:00:00Z",
      updated_at: now.toISOString(),
      default_branch: "main",
      owner: { login: repository.split("/")[0], avatar_url: "https://avatars.githubusercontent.com/u/1?v=4", html_url: `https://github.com/${repository.split("/")[0]}` },
    },
    activity: {
      weekly: Array.from({ length: 52 }, (_, index) => ({ week: Math.floor(now.getTime() / 1000) - (51 - index) * 604800, total: index + 1, days: [1, 2, 1, 0, 0, 2, 1] })),
      participation: { owner: [1, 2], all: [3, 5] },
      contributorActivity: months.map((month, index) => ({ month, active: index + 1, new: index ? 1 : 2 })),
      coverage: "complete",
    },
    issues: {
      sampled: 8, open: 5, closed: 3, unanswered: 2,
      averageFirstResponseHours: 9, medianFirstResponseHours: 4,
      averageClosingDays: 2.4, medianClosingDays: 1.8, responses: 5,
      responseOutcomes: { sampled: 8, replied: 5, confirmedNoReply: 2, incomplete: 1 },
      responseSamplingMethod: "issue-specific-v1",
      trend: months.map((month, index) => ({ month, created: index + 1, resolved: index })),
      coverage: "sampled",
    },
    pulls: {
      sampled: 6, open: 2, closed: 4, merged: 3,
      trend: months.map((month, index) => ({ month, created: index + 2, resolved: index + 1 })),
      coverage: "sampled",
    },
    contributors: {
      totalSampled: 3,
      top: [{ login: "contributor", avatar_url: "https://avatars.githubusercontent.com/u/2?v=4", html_url: "https://github.com/contributor", contributions: 80 }],
      coverage: "top-100",
    },
    releases: {
      items: [{ id: 1, name: "v1.0.0", tag_name: "v1.0.0", html_url: `https://github.com/${repository}/releases`, published_at: now.toISOString(), draft: false, prerelease: false }],
      totalSampled: 1,
      latest: { id: 1, name: "v1.0.0", tag_name: "v1.0.0", html_url: `https://github.com/${repository}/releases`, published_at: now.toISOString(), draft: false, prerelease: false },
      monthly: months.map((month, index) => ({ month, count: index === 11 ? 1 : 0 })),
      coverage: "sampled",
    },
    analyzedAt: now.toISOString(),
    cache: { source: "fresh", expiresAt: new Date(now.getTime() + 1800_000).toISOString() },
  };
}

test.beforeEach(async ({ context }) => {
  await context.route("**/api/analyze/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const repository = decodeURIComponent(pathname.replace("/api/analyze/", ""));
    if (repository === "org/failure") {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "GitHub is temporarily unavailable." }) });
      return;
    }
    if (repository === "org/missing") {
      await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "Repository not found or it is not publicly accessible." }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fixture(repository)) });
  });
});

test("opens dashboard, switches reporting period, and views repository analytics", async ({ page }) => {
  await page.goto("/dashboard?repo=facebook%2Freact");
  await expect(page.getByRole("heading", { name: /Project overview/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "facebook/react" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Health score" })).toBeVisible();
  await expect(page.getByText("6 of 6 signals · 100% coverage")).toBeVisible();
  await expect(page.getByText("Release recency", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { name: "Commit activity" })).toBeVisible();
  await expect(page.getByText(/MongoDB/i)).toHaveCount(0);
  await page.getByRole("button", { name: "26W" }).click();
  await expect(page.getByRole("button", { name: "26W" })).toHaveClass(/selected/);
  await page.getByRole("tablist", { name: "Activity chart" }).getByRole("tab", { name: "Issues" }).click();
  await expect(page.getByRole("heading", { name: "Issue flow" })).toBeVisible();
});

test("compares repositories on dedicated route and handles invalid input and GitHub API failures", async ({ page }) => {
  await page.goto("/dashboard/compare?repo=facebook%2Freact");
  await expect(page.getByRole("link", { name: "facebook/react" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Compare", exact: true })).toHaveClass(/active/);
  await expect(page.getByRole("textbox", { name: "GitHub repository" })).toHaveValue("facebook/react");
  await page.getByRole("textbox", { name: "Repository to compare" }).fill("vercel/next.js");
  await page.getByRole("button", { name: "Add repository" }).click();
  await expect(page.getByRole("columnheader", { name: /vercel\/next\.js/i })).toBeVisible();

  const repoBox = page.getByRole("textbox", { name: "GitHub repository" });
  await expect(repoBox).toHaveValue("facebook/react");
  await repoBox.fill("not a repository");
  await expect(repoBox).toHaveValue("not a repository");
  await repoBox.press("Enter");
  await expect(page.locator(".error-banner")).toContainText("owner/name");

  await repoBox.fill("org/failure");
  await repoBox.press("Enter");
  await expect(page.locator(".error-banner")).toContainText("GitHub is temporarily unavailable.");
});

test("displays not-found errors for inaccessible repositories", async ({ page }) => {
  await page.goto("/dashboard?repo=facebook%2Freact");
  await expect(page.getByRole("link", { name: "facebook/react" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "GitHub repository" })).toHaveValue("facebook/react");
  const repoBox = page.getByRole("textbox", { name: "GitHub repository" });
  await expect(repoBox).toHaveValue("facebook/react");
  await repoBox.fill("org/missing");
  await expect(repoBox).toHaveValue("org/missing");
  await repoBox.press("Enter");
  await expect(page.locator(".error-banner")).toContainText("Repository not found");
});

test("supports the compact mobile navigation and dashboard layout", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard?repo=facebook%2Freact");
  await expect(page.getByRole("link", { name: "facebook/react" })).toBeVisible();
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("button", { name: "Compare", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close menu" }).click();
  await expect(page.getByRole("textbox", { name: "GitHub repository" })).toBeVisible();
});

test("restores a comparison and commit period from a copied report URL", async ({ page, context }) => {
  await page.goto("/dashboard?repo=facebook%2Freact#compare");
  await expect(page).toHaveURL(/\/dashboard\/compare/);
  await expect(page.getByRole("link", { name: "facebook/react" })).toBeVisible();
  await page.getByRole("textbox", { name: "Repository to compare" }).fill("vercel/next.js");
  await page.getByRole("button", { name: "Add repository" }).click();
  await expect(page.getByRole("columnheader", { name: /vercel\/next\.js/i })).toBeVisible();
  await page.getByRole("button", { name: "Copy link" }).click();

  await page.getByRole("button", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { name: "Commit activity" })).toBeVisible();
  await page.getByRole("button", { name: "26W" }).click();
  await expect(page.getByRole("button", { name: "26W" })).toHaveClass(/selected/);

  const reportUrl = await page.evaluate(() => {
    const params = new URLSearchParams(location.search);
    return `${location.origin}/dashboard/compare?${params}`;
  });

  const freshPage = await context.newPage();
  await freshPage.goto(reportUrl);
  await expect(freshPage.getByRole("link", { name: "facebook/react" })).toBeVisible();
  await expect(freshPage.getByRole("columnheader", { name: /vercel\/next\.js/i })).toBeVisible();
  await freshPage.getByRole("button", { name: "Analytics" }).click();
  await expect(freshPage.getByRole("button", { name: "26W" })).toHaveClass(/selected/);
});

test("opens command palette via quick search, escapes, and analyzes a repository", async ({ page }) => {
  await page.goto("/dashboard?repo=facebook%2Freact");
  await expect(page.getByRole("link", { name: "facebook/react" })).toBeVisible();

  await page.getByRole("button", { name: "Open command palette" }).click();
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Open command palette" }).click();
  await expect(dialog).toBeVisible();
  await page.getByRole("textbox", { name: "Search commands and repositories" }).fill("vitejs/vite");
  await page.getByRole("option", { name: /Analyze vitejs\/vite/ }).click();
  await expect(page.getByRole("link", { name: "vitejs/vite" })).toBeVisible();
});

test("collapses navigation and honors the reduced-motion preference", async ({ page }) => {
  await page.goto("/dashboard?repo=facebook%2Freact");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await expect(page.getByRole("complementary").getByRole("button", { name: "Architecture" })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Understand code\./i })).toBeVisible();
});

test("orbits and inspects repository layers using the keyboard", async ({ page }) => {
  await page.route("**/api/architecture/**", (route) => route.fulfill({
    json: {
      repository: "facebook/react", defaultBranch: "main", totalFiles: 2, truncated: false,
      stack: ["React"], topDirectories: [], mermaid: "flowchart LR",
      nodes: [
        { id: "ui", label: "UI", subtitle: "Interface", fileCount: 1, directories: [{ name: "app", count: 1 }], sampleFiles: ["app/page.tsx"], tier: 0 },
        { id: "api", label: "API", subtitle: "Routes", fileCount: 1, directories: [{ name: "app/api", count: 1 }], sampleFiles: ["app/api/route.ts"], tier: 1 },
      ],
      edges: [{ from: "ui", to: "api", label: "requests" }],
    },
  }));
  await page.goto("/dashboard/architecture?repo=facebook%2Freact");
  await page.getByRole("button", { name: "3D explorer" }).click();
  const layer = page.getByRole("group", { name: "3D repository directory graph" }).getByRole("button", { name: "app/api" });
  await layer.press("Enter");
  await expect(layer).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: "app/api/route.ts" })).toBeVisible();
  await page.getByRole("button", { name: "System flow" }).click();
  await expect(page.getByRole("link", { name: "app/api/route.ts" })).toBeVisible();
});

test("grounds assistant prompts in the report and uses the browser model when supported", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, "LanguageModel", {
      configurable: true,
      value: {
        availability: async () => "available",
        create: async () => ({
          prompt: async (input: string) => {
            if (input.includes("facebook/react") && input.includes("improve")) {
              return "Prioritize faster first responses on open issues.";
            }
            return "Missing context.";
          },
          destroy: () => undefined,
        }),
      },
    });
  });
  await page.goto("/dashboard?repo=facebook%2Freact");
  await page.getByRole("button", { name: "Ask Pulse AI" }).click();
  const dialog = page.getByRole("dialog", { name: "Pulse AI Assistant" });
  await expect(dialog).toBeVisible();

  // Instant greeting without LanguageModel
  await dialog.getByRole("textbox", { name: "Ask Pulse AI a question" }).fill("hii");
  await dialog.getByRole("button", { name: "Send message" }).click();
  await expect(dialog).toContainText("Hey!");

  // Direct factual report lookup
  await dialog.getByRole("textbox", { name: "Ask Pulse AI a question" }).fill("How quickly are issues answered?");
  await dialog.getByRole("button", { name: "Send message" }).click();
  await expect(dialog).toContainText("5 observed replies");

  // Analytical question routed to on-device LanguageModel
  await dialog.getByRole("textbox", { name: "Ask Pulse AI a question" }).fill("How can this repository improve?");
  await dialog.getByRole("button", { name: "Send message" }).click();
  await expect(dialog).toContainText("Prioritize faster first responses on open issues.");
});

test("launches the workspace from the landing page, activates preview tabs, and morphs particles", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Understand code\./i })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Landing navigation" }).getByRole("link", { name: "GitHub" })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Landing navigation" }).getByRole("link", { name: "Architecture" }).click();
  await expect(page.getByRole("tab", { name: "Architecture" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("navigation", { name: "Landing navigation" }).getByRole("link", { name: "Pulse AI" }).click();
  await expect(page.getByRole("tab", { name: "Pulse AI" })).toHaveAttribute("aria-selected", "true");

  const sculpture = page.getByRole("button", { name: /Interactive particle sculpture/i });
  await expect(sculpture).toHaveAttribute("aria-label", /Wave/);
  await sculpture.click();
  await expect(sculpture).toHaveAttribute("aria-label", /Sphere/);

  const cursor = page.locator(".signature-cursor");
  await page.mouse.move(350, 250);
  await expect(cursor).toHaveAttribute("data-visible", "");
  await page.mouse.move(550, 420, { steps: 3 });
  await expect.poll(() => cursor.evaluate((element) =>
    Number(new DOMMatrixReadOnly(getComputedStyle(element).transform).m41),
  )).toBeGreaterThan(549);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(cursor).not.toHaveAttribute("data-visible", "");

  await page.getByRole("button", { name: /Explore dashboard/i }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.locator(".signature-cursor")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "GitHub repository" })).toBeVisible();
});

test("hides floating AI launcher on the dedicated Pulse AI route", async ({ page }) => {
  await page.goto("/dashboard/ai?repo=facebook%2Freact");
  await expect(page.getByRole("heading", { name: "Pulse AI copilot." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ask Pulse AI" })).toHaveCount(0);
});
