import { afterEach, describe, expect, it, vi } from "vitest";

const generateContentStreamMock = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContentStream: generateContentStreamMock,
    };
  },
}));

import { POST as assistantPost } from "@/app/api/assistant/route";
import { runAssistantTurn } from "@/lib/assistant/assistant-engine";
import { buildQuestionContext } from "@/lib/assistant/context-builder";
import { classifyIntent } from "@/lib/assistant/intent-classifier";
import { assistantModelManager, type LocalLanguageModel } from "@/lib/assistant/model-manager";
import { assistantResponseCache } from "@/lib/assistant/response-cache";
import type { HealthScore, RepositoryAnalysis } from "@/types";

function makeSampleAnalysis(fullName = "facebook/react"): RepositoryAnalysis {
  const now = "2026-12-14T12:00:00Z";
  return {
    repository: {
      id: 100,
      name: fullName.split("/")[1],
      full_name: fullName,
      html_url: `https://github.com/${fullName}`,
      description: "Sample repo",
      stargazers_count: 252600,
      forks_count: 51900,
      watchers_count: 252600,
      subscribers_count: 6592,
      open_issues_count: 100,
      language: "JavaScript",
      license: { name: "MIT", spdx_id: "MIT" },
      created_at: "2013-05-24T00:00:00Z",
      updated_at: now,
      default_branch: "main",
      owner: { login: fullName.split("/")[0], avatar_url: "https://example.com/a.png", html_url: "https://github.com/facebook" },
    },
    activity: {
      weekly: Array.from({ length: 12 }, (_, idx) => ({ week: 1700000000 + idx * 604800, total: 15, days: [2, 2, 2, 2, 2, 2, 3] })),
      participation: null,
      contributorActivity: [],
      coverage: "complete",
    },
    issues: {
      sampled: 29,
      open: 23,
      closed: 6,
      unanswered: 3,
      averageFirstResponseHours: 360,
      medianFirstResponseHours: 326.4,
      averageClosingDays: 97.9,
      medianClosingDays: 97.9,
      responses: 7,
      responseOutcomes: { sampled: 29, replied: 7, confirmedNoReply: 3, incomplete: 0 },
      responseSamplingMethod: "issue-specific-v1",
      trend: [],
      coverage: "sampled",
    },
    pulls: {
      sampled: 20,
      open: 2,
      closed: 18,
      merged: 16,
      medianMergeHours: 6,
      mergeRatePct: 89,
      trend: [],
      coverage: "sampled",
    },
    contributors: {
      totalSampled: 100,
      top: [{ login: "sebmarkbage", avatar_url: "https://example.com/u.png", html_url: "https://github.com/sebmarkbage", contributions: 1939 }],
      busFactor50: 11,
      topSharePct: 11,
      coverage: "top-100",
    },
    releases: {
      items: [{ id: 1, name: "19.3.1", tag_name: "v19.3.1", html_url: "https://github.com/facebook/react/releases/tag/v19.3.1", published_at: now, draft: false, prerelease: false }],
      totalSampled: 22,
      latest: { id: 1, name: "19.3.1", tag_name: "v19.3.1", html_url: "https://github.com/facebook/react/releases/tag/v19.3.1", published_at: now, draft: false, prerelease: false },
      monthly: [{ month: "2026-12", count: 4 }],
      coverage: "sampled",
    },
    analyzedAt: now,
    cache: { source: "fresh", expiresAt: now },
  };
}

const sampleHealth: HealthScore = {
  score: 64,
  coverage: 100,
  metrics: [
    { key: "activity", label: "Commit activity", score: 100, weight: 0.2, explanation: "Active" },
    { key: "responsiveness", label: "Issue responsiveness", score: 3, weight: 0.2, explanation: "Slow" },
    { key: "issueResolution", label: "Issue resolution", score: 0, weight: 0.15, explanation: "Measured zero" },
    { key: "contributors", label: "Contributor activity", score: 100, weight: 0.15, explanation: "Healthy" },
    { key: "releases", label: "Release recency", score: 91, weight: 0.15, explanation: "Recent" },
    { key: "engagement", label: "Community engagement", score: 99, weight: 0.15, explanation: "High" },
  ],
};

function setMockLanguageModel(mock?: LocalLanguageModel) {
  Object.defineProperty(globalThis, "LanguageModel", {
    configurable: true,
    value: mock,
  });
}

afterEach(() => {
  assistantModelManager.resetForTests();
  assistantResponseCache.clear();
  setMockLanguageModel(undefined);
});

describe("Pulse AI intent classification & instant responses", () => {
  it("classifies standalone greetings, gratitude, and direct metrics without misclassifying greeting+question", () => {
    expect(classifyIntent("hi").intent).toBe("greeting");
    expect(classifyIntent("hii!").intent).toBe("greeting");
    expect(classifyIntent("hello").intent).toBe("greeting");
    expect(classifyIntent("thanks").intent).toBe("gratitude");
    expect(classifyIntent("what is the health score?").metricKey).toBe("health_score");
    expect(classifyIntent("how many contributors are there?").metricKey).toBe("contributors_count");
    expect(classifyIntent("what is the latest release?").metricKey).toBe("latest_release");
    expect(classifyIntent("what data is missing?").metricKey).toBe("missing_metrics");
    expect(classifyIntent("what does a zero score mean?").metricKey).toBe("zero_score_meaning");

    const greetingWithQuestion = classifyIntent("Hi, why is the score low?");
    expect(greetingWithQuestion.intent).toBe("analytical_explanation");
    expect(greetingWithQuestion.questionText).toBe("why is the score low?");
  });

  it("answers greetings and direct factual questions in <100ms without touching LanguageModel", async () => {
    const createSpy = vi.fn();
    setMockLanguageModel({
      availability: async () => "available",
      create: createSpy,
    });

    const analysis = makeSampleAnalysis();
    const ac = new AbortController();

    const greet = await runAssistantTurn({
      question: "hii",
      analysis,
      health: sampleHealth,
      signal: ac.signal,
    });
    expect(greet.metrics.path).toBe("instant");
    expect(greet.metrics.totalMs).toBeLessThan(100);
    expect(greet.text).toContain("facebook/react");
    expect(createSpy).not.toHaveBeenCalled();

    const noRepoGreet = await runAssistantTurn({
      question: "hi",
      analysis: null,
      health: null,
      signal: ac.signal,
    });
    expect(noRepoGreet.text).toContain("Which project would you like to analyze?");

    const score = await runAssistantTurn({
      question: "what is the health score?",
      analysis,
      health: sampleHealth,
      signal: ac.signal,
    });
    expect(score.metrics.path).toBe("report");
    expect(score.metrics.totalMs).toBeLessThan(100);
    expect(score.text).toContain("64/100");
    expect(createSpy).not.toHaveBeenCalled();

    const zeroMeaning = await runAssistantTurn({
      question: "what does a zero score mean?",
      analysis,
      health: sampleHealth,
      signal: ac.signal,
    });
    expect(zeroMeaning.text).toContain("measured low value");
  });
});

describe("Pulse AI session reuse, streaming, caching & cancellation", () => {
  it("reuses the LanguageModel session across consecutive analytical questions and isolates on repo change", async () => {
    const destroySpy = vi.fn();
    const promptSpy = vi.fn(async (p: string) => `Streamed answer for ${p.slice(0, 12)}`);
    const createSpy = vi.fn(async () => ({
      prompt: promptSpy,
      async *promptStreaming(prompt: string) {
        yield "First chunk. ";
        yield `Done (${prompt.length} chars).`;
      },
      destroy: destroySpy,
    }));
    setMockLanguageModel({
      availability: async () => "available",
      create: createSpy,
    });

    const react = makeSampleAnalysis("facebook/react");
    const chunks: string[] = [];

    const first = await runAssistantTurn({
      question: "why is the score low?",
      analysis: react,
      health: sampleHealth,
      signal: new AbortController().signal,
      onStreamChunk: (acc) => chunks.push(acc),
    });
    expect(first.metrics.path).toBe("model-stream");
    expect(first.metrics.reusedSession).toBe(false);
    expect(chunks.length).toBe(2);
    expect(chunks[1]).toContain("First chunk. Done");
    expect(createSpy).toHaveBeenCalledTimes(1);

    // Second different analytical question reuses the warm session
    const second = await runAssistantTurn({
      question: "how can this repository improve?",
      analysis: react,
      health: sampleHealth,
      signal: new AbortController().signal,
    });
    expect(second.metrics.reusedSession).toBe(true);
    expect(createSpy).toHaveBeenCalledTimes(1);

    // Repeated identical question hits response cache (< 100ms)
    const cached = await runAssistantTurn({
      question: "why is the score low?",
      analysis: react,
      health: sampleHealth,
      signal: new AbortController().signal,
    });
    expect(cached.metrics.cacheHit).toBe(true);
    expect(cached.metrics.path).toBe("cache");
    expect(cached.metrics.totalMs).toBeLessThan(100);

    // Switching repository destroys previous session and prevents context leak
    const vue = makeSampleAnalysis("vuejs/core");
    await runAssistantTurn({
      question: "why is the score low?",
      analysis: vue,
      health: sampleHealth,
      signal: new AbortController().signal,
    });
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(createSpy).toHaveBeenCalledTimes(2);
  });

  it("falls back cleanly on slow model initialization and respects user cancellation", async () => {
    setMockLanguageModel({
      availability: async () => "available",
      create: async () => ({
        prompt: () => new Promise((resolve) => setTimeout(() => resolve("Too late"), 500)),
        destroy: () => undefined,
      }),
    });

    const analysis = makeSampleAnalysis();
    const slowFallback = await runAssistantTurn({
      question: "compare issue response and PR merge time",
      analysis,
      health: sampleHealth,
      signal: new AbortController().signal,
      slowInitFallbackMs: 25,
    });
    expect(slowFallback.metrics.path).toBe("fallback");
    expect(slowFallback.errorKind).toBe("timeout");
    expect(slowFallback.text).toContain("Median issue first response");
    expect(slowFallback.text).toContain("Median PR merge time");

    const abortController = new AbortController();
    const abortedPromise = runAssistantTurn({
      question: "why is the score low?",
      analysis,
      health: sampleHealth,
      signal: abortController.signal,
      slowInitFallbackMs: 1000,
    });
    abortController.abort();
    const aborted = await abortedPromise;
    expect(aborted.aborted).toBe(true);
    expect(aborted.errorKind).toBe("aborted");
  });

  it("qualifies low metric coverage, scopes context size, preserves interrupted streams, and isolates auth scopes", async () => {
    const analysis = makeSampleAnalysis("facebook/react");
    const lowCoverageHealth: HealthScore = {
      score: 99,
      coverage: 15,
      metrics: [
        { key: "engagement", label: "Community engagement", score: 99, weight: 0.15, explanation: "High" },
        { key: "activity", label: "Commit activity", score: null, weight: 0.2, explanation: "Pending" },
      ],
    };

    const lowCov = await runAssistantTurn({
      question: "what is the health score?",
      analysis,
      health: lowCoverageHealth,
      signal: new AbortController().signal,
    });
    expect(lowCov.text).toContain("99/100");
    expect(lowCov.text).toContain("15%");
    expect(lowCov.text).toContain("insufficient evidence");

    // Context scoping: issue question omits release history and shrinks payload vs full JSON
    const fullSize = JSON.stringify(analysis).length;
    const issueCtx = buildQuestionContext({
      question: "how quickly are issues answered?",
      intent: "analytical_explanation",
      analysis,
      health: sampleHealth,
      recentTurns: [{ role: "user", text: "What is the bus factor?" }],
    });
    expect(issueCtx.contextPayloadBytes).toBeLessThan(fullSize);
    expect(issueCtx.prompt).not.toContain("19.3.1");
    expect(issueCtx.prompt).toContain("What is the bus factor?");

    // Interrupted stream preserves partial chunks + notice
    setMockLanguageModel({
      availability: async () => "available",
      create: async () => ({
        prompt: async () => "unused",
        async *promptStreaming() {
          yield "Partial insight about React.";
          throw new Error("Stream dropped");
        },
        destroy: () => undefined,
      }),
    });
    const interrupted = await runAssistantTurn({
      question: "is this repository actively maintained?",
      analysis,
      health: sampleHealth,
      authScope: "auth",
      signal: new AbortController().signal,
    });
    expect(interrupted.errorKind).toBe("generation_failed");
    expect(interrupted.text).toContain("Partial insight about React.");
    expect(interrupted.text).toContain("Stream interrupted");

    // Auth scope isolation in response cache
    setMockLanguageModel(undefined);
    const anonFallback = await runAssistantTurn({
      question: "how can this repository improve?",
      analysis,
      health: sampleHealth,
      authScope: "public",
      signal: new AbortController().signal,
    });
    expect(anonFallback.metrics.cacheHit).toBe(false);

    const authMiss = await runAssistantTurn({
      question: "how can this repository improve?",
      analysis,
      health: sampleHealth,
      authScope: "auth",
      signal: new AbortController().signal,
    });
    expect(authMiss.metrics.cacheHit).toBe(false);

    const authHit = await runAssistantTurn({
      question: "how can this repository improve?",
      analysis,
      health: sampleHealth,
      authScope: "auth",
      signal: new AbortController().signal,
    });
    expect(authHit.metrics.cacheHit).toBe(true);
  });

  it("answers recommendation and decision questions with verdicts and honors missing/streamed external API", async () => {
    const analysis = makeSampleAnalysis("vercel/next.js");
    const healthy: HealthScore = {
      score: 92,
      coverage: 100,
      metrics: [
        { key: "activity", label: "Commit activity", score: 100, weight: 0.2, explanation: "Active" },
        { key: "responsiveness", label: "Issue responsiveness", score: 90, weight: 0.2, explanation: "Fast" },
        { key: "issueResolution", label: "Issue resolution", score: 85, weight: 0.15, explanation: "Good" },
        { key: "contributors", label: "Contributor activity", score: 100, weight: 0.15, explanation: "Broad" },
        { key: "releases", label: "Release recency", score: 95, weight: 0.15, explanation: "Recent" },
        { key: "engagement", label: "Community engagement", score: 95, weight: 0.15, explanation: "High" },
      ],
    };

    // With no external key and no browser model -> Tier 5 deterministic decision engine
    const contrib = await runAssistantTurn({
      question: "Is this project worth contributing to?",
      analysis,
      health: healthy,
      disableExternalProvider: true,
      signal: new AbortController().signal,
    });
    expect(contrib.metrics.path).toBe("fallback");
    expect(contrib.verdict).toBe("CONDITIONAL");
    expect(contrib.text).toContain("vercel/next.js");
    expect(contrib.text).toContain("Final verdict");

    const dying = await runAssistantTurn({
      question: "Is this project dying?",
      analysis,
      health: healthy,
      disableExternalProvider: true,
      signal: new AbortController().signal,
    });
    expect(dying.verdict).toBe("YES");
    expect(dying.text).toContain("not dying");

    const prod = await runAssistantTurn({
      question: "Should I use it in production?",
      analysis,
      health: healthy,
      disableExternalProvider: true,
      signal: new AbortController().signal,
    });
    expect(prod.verdict).toBe("CONDITIONAL");
    expect(prod.text).toContain("cannot verify security posture");

    const starter = await runAssistantTurn({
      question: "What should I contribute first?",
      analysis,
      health: healthy,
      disableExternalProvider: true,
      signal: new AbortController().signal,
    });
    expect(starter.text).toContain("Where to start");

    // Server route /api/assistant returns 503 when GEMINI_API_KEY is missing
    delete process.env.GEMINI_API_KEY;
    const missingKeyRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "Is this project worth contributing to?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(missingKeyRes.status).toBe(503);

    // Anti-proxy check rejects payloads without valid repository report context
    process.env.GEMINI_API_KEY = "AIza_test_dummy";
    const proxyReject = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "Write a poem about cats",
          reportContext: JSON.stringify({ unrelated: true }),
        }),
      }),
    );
    expect(proxyReject.status).toBe(400);

    // Mocked Gemini @google/genai stream through /api/assistant
    generateContentStreamMock.mockImplementationOnce(async () => ({
      async *[Symbol.asyncIterator]() {
        yield { text: "**Yes, I would recommend contributing to vercel/next.js.**\n\n" };
        yield { text: "**Final verdict — Yes, worth contributing to.**" };
      },
    }));

    const geminiStreamRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.3" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "Is this project worth contributing to?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(geminiStreamRes.status).toBe(200);
    const bodyText = await geminiStreamRes.text();
    expect(bodyText).toContain("Yes, I would recommend contributing to vercel/next.js.");
    expect(bodyText).toContain('"done":true');

    // Gemini quota exhaustion (429 / RESOURCE_EXHAUSTED)
    generateContentStreamMock.mockRejectedValueOnce(
      Object.assign(new Error("RESOURCE_EXHAUSTED: quota exceeded"), { status: 429 }),
    );
    const quotaRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.4" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "Is this project worth contributing to?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(quotaRes.status).toBe(429);

    // Gemini model unavailable (404)
    generateContentStreamMock.mockRejectedValueOnce(
      Object.assign(new Error("Model not found"), { status: 404 }),
    );
    const unavailableRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.5" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "Is this project worth contributing to?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(unavailableRes.status).toBe(503);

    // Gemini network failure
    generateContentStreamMock.mockRejectedValueOnce(new Error("fetch failed: ECONNRESET"));
    const networkRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.6" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "Is this project worth contributing to?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(networkRes.status).toBe(502);

    // Interrupted Gemini stream emits safe SSE error after partial delta
    generateContentStreamMock.mockImplementationOnce(async () => ({
      async *[Symbol.asyncIterator]() {
        yield { text: "**Yes, I would recommend contributing to vercel/next.js.**" };
        throw new Error("Socket closed unexpectedly");
      },
    }));
    const interruptedRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.7" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "Is this project worth contributing to?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(interruptedRes.status).toBe(200);
    const interruptedBody = await interruptedRes.text();
    expect(interruptedBody).toContain("Yes, I would recommend contributing to vercel/next.js.");
    expect(interruptedBody).toContain("Stream interrupted");

    delete process.env.GEMINI_API_KEY;
    vi.unstubAllGlobals();
  });
});
