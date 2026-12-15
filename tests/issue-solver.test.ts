import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as sourcePost } from "@/app/api/issues/source/route";
import { GET as issuesListGet } from "@/app/api/issues/route";
import { resolveOutputTokenBudget } from "@/lib/assistant/context-builder";
import { classifyIntent } from "@/lib/assistant/intent-classifier";
import {
  buildIndividualIssueFallback,
  cleanIssueTemplate,
} from "@/lib/assistant/issue-intelligence";
import { clearMemoryCache } from "@/lib/cache/memory";
import { clearGitHubEtagCache } from "@/lib/github/client";
import {
  extractIssueHints,
  extractRelevantExcerpts,
  getIssueSourceContext,
  isExcludedSourcePath,
} from "@/lib/github/source";
import type { IssueDetail } from "@/types";

describe("Phase 2C.3 Pulse AI Issue Solver & Source Code Intelligence", () => {
  afterEach(() => {
    clearMemoryCache();
    clearGitHubEtagCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("detects natural and imperfect solver intents and selects adaptive output budgets", () => {
    for (const msg of [
      "Its fix code",
      "Show me its fix code",
      "Fix this",
      "Write the patch",
      "Give me the final code",
      "Tell me exactly what to change",
    ]) {
      const c = classifyIntent(msg, true);
      expect(c.solverIntent).toBe("generate_fix");
      expect(resolveOutputTokenBudget(c.intent, c.solverIntent)).toBe(4096);
    }

    expect(classifyIntent("Which file do I edit?", true).solverIntent).toBe("find_relevant_files");
    expect(classifyIntent("Show me the existing code", true).solverIntent).toBe("explain_existing_code");
    expect(classifyIntent("Why is this happening?", true).solverIntent).toBe("explain_root_cause");
    expect(classifyIntent("Explain in simple words", true).solverIntent).toBe("simplify_explanation");
    expect(classifyIntent("Generate test cases", true).solverIntent).toBe("generate_tests");
    expect(classifyIntent("How do I run the test?", true).solverIntent).toBe("how_to_run_tests");
    expect(classifyIntent("How do I submit a PR?", true).solverIntent).toBe("prepare_pr");
    expect(resolveOutputTokenBudget("greeting")).toBe(512);
  });

  it("excludes binaries, secrets, lockfiles, and extracts line-numbered excerpts safely", () => {
    expect(isExcludedSourcePath("node_modules/react/index.js")).toBe(true);
    expect(isExcludedSourcePath("dist/bundle.min.js")).toBe(true);
    expect(isExcludedSourcePath("package-lock.json")).toBe(true);
    expect(isExcludedSourcePath(".env.local")).toBe(true);
    expect(isExcludedSourcePath("assets/logo.png")).toBe(true);
    expect(isExcludedSourcePath("packages/react/src/Result.ts")).toBe(false);

    const hints = extractIssueHints(
      "Bug in packages/shared/Result.ts when calling andThen() and orElse() with Result types",
    );
    expect(hints.explicitPaths).toContain("packages/shared/Result.ts");
    expect(hints.symbols).toContain("andThen");
    expect(hints.symbols).toContain("orElse");

    const binary = extractRelevantExcerpts(
      "abc\u0000def",
      "packages/shared/Result.ts",
      ["andThen"],
      "explicit_path",
      "https://github.com/facebook/react/blob/sha1",
    );
    expect(binary).toBeNull();

    const source = [
      'import type { Result } from "./types";',
      "",
      "export function ok<T>(value: T): Result<T, never> {",
      "  return { ok: true, value };",
      "}",
      "",
      "export function andThen<T, U, E>(res: Result<T, E>, fn: (v: T) => Result<U, E>) {",
      "  return res.ok ? fn(res.value) : res;",
      "}",
    ].join("\n");
    const excerpt = extractRelevantExcerpts(
      source,
      "packages/shared/Result.ts",
      ["andThen"],
      "explicit_path",
      "https://github.com/facebook/react/blob/sha1",
    );
    expect(excerpt).not.toBeNull();
    expect(excerpt!.startLine).toBe(1);
    expect(excerpt!.snippet).toContain("7: export function andThen");
    expect(excerpt!.githubUrl).toContain("#L1-L9");
  });

  it("pins commit SHA, handles truncated trees, skips oversized files, and serves /api/issues/source", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        if (url.pathname === "/repos/facebook/react") {
          return new Response(
            JSON.stringify({
              id: 1,
              name: "react",
              full_name: "facebook/react",
              html_url: "https://github.com/facebook/react",
              default_branch: "main",
              private: false,
              visibility: "public",
              owner: { login: "facebook", avatar_url: "", html_url: "" },
            }),
            { status: 200 },
          );
        }
        if (url.pathname === "/repos/facebook/react/commits/main") {
          return new Response(JSON.stringify({ sha: "deadbeef1234567890" }), { status: 200 });
        }
        if (url.pathname === "/repos/facebook/react/git/trees/deadbeef1234567890") {
          return new Response(
            JSON.stringify({
              sha: "deadbeef1234567890",
              truncated: true,
              tree: [
                { path: "package.json", type: "blob", size: 200 },
                { path: "packages/oversized.ts", type: "blob", size: 250_000 },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.pathname.endsWith("/contents/packages/shared/Result.ts")) {
          return new Response(
            JSON.stringify({
              type: "file",
              size: 120,
              encoding: "base64",
              content: Buffer.from("export function andThen() { return null; }\n").toString("base64"),
            }),
            { status: 200 },
          );
        }
        if (url.pathname.includes("/contents/package.json")) {
          return new Response(
            JSON.stringify({
              type: "file",
              size: 120,
              encoding: "base64",
              content: Buffer.from(JSON.stringify({ scripts: { test: "yarn test" } })).toString("base64"),
            }),
            { status: 200 },
          );
        }
        if (url.pathname.endsWith("/contents/packages/shared")) {
          return new Response(
            JSON.stringify([
              { path: "packages/shared/Result.ts", type: "file" },
              { path: "packages/shared/Result.test.ts", type: "file" },
            ]),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const ctx = await getIssueSourceContext({
      repository: "facebook/react",
      issueText: "Type mismatch in packages/shared/Result.ts with andThen()",
    });
    expect(ctx.commitSha).toBe("deadbeef1234567890");
    expect(ctx.truncatedTree).toBe(true);
    expect(ctx.testCommandHint).toContain("yarn test");
    expect(ctx.files.some((f) => f.path === "packages/shared/Result.ts")).toBe(true);
    expect(ctx.files.some((f) => f.path === "packages/oversized.ts")).toBe(false);

    const routeRes = await sourcePost(
      new Request("http://localhost/api/issues/source", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repository: "facebook/react",
          issueText: "Type mismatch in packages/shared/Result.ts with andThen()",
        }),
      }),
    );
    expect(routeRes.status).toBe(200);
  });

  it("cleans issue templates, builds Basic Mode solver guidance, and allows pagination beyond page 100", async () => {
    const rawTemplate = [
      "### What kind of issue is this?",
      "- [x] Bug",
      "### React version",
      "<details><summary>Logs</summary>noise</details>",
      "TypeError: Cannot read properties of undefined (reading 'andThen')",
    ].join("\n");
    const cleaned = cleanIssueTemplate(rawTemplate);
    expect(cleaned).not.toContain("What kind of issue is this?");
    expect(cleaned).toContain("TypeError: Cannot read properties of undefined");

    const detail: IssueDetail = {
      number: 38764,
      title: "Result.ts andThen generic inference",
      state: "open",
      htmlUrl: "https://github.com/facebook/react/issues/38764",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-10T00:00:00Z",
      commentsCount: 0,
      author: null,
      assignees: [],
      labels: [],
      milestone: null,
      bodyPreview: "",
      body: rawTemplate,
      linkedPulls: [],
    };
    const fallback = buildIndividualIssueFallback(
      "Give me the fix code",
      "facebook/react",
      detail,
      [],
      null,
      "generate_fix",
      null,
    );
    expect(fallback).toContain("Guided Investigation for #38764");
    expect(fallback).not.toContain("What kind of issue is this?");

    // Pagination beyond page 100 is accepted by /api/issues
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        if (url.pathname === "/repos/vercel/next.js") {
          return new Response(
            JSON.stringify({
              id: 1,
              name: "next.js",
              full_name: "vercel/next.js",
              html_url: "https://github.com/vercel/next.js",
              default_branch: "canary",
              private: false,
              visibility: "public",
              has_issues: true,
              owner: { login: "vercel", avatar_url: "", html_url: "" },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const page120 = await issuesListGet(
      new Request("http://localhost/api/issues?repo=vercel/next.js&page=120&cursor=rest%3A120%3A0%3A120"),
    );
    expect(page120.status).toBe(200);
  });
});
