import { afterEach, describe, expect, it, vi } from "vitest";

const generateContentStreamMock = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: class {
      models = {
        generateContentStream: generateContentStreamMock,
      };
    },
  };
});

import { ThinkingLevel } from "@google/genai";
import { POST as assistantPost } from "@/app/api/assistant/route";
import { runAssistantTurn } from "@/lib/assistant/assistant-engine";
import { buildQuestionContext } from "@/lib/assistant/context-builder";
import { condenseTurnText, normalizeConversationTurns } from "@/lib/assistant/conversation";
import { classifyIntent } from "@/lib/assistant/intent-classifier";
import { assistantModelManager, type LocalLanguageModel } from "@/lib/assistant/model-manager";
import {
  buildThinkingConfig,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_MODEL,
  getGeminiCircuitState,
  resetGeminiCircuitBreakers,
} from "@/lib/assistant/providers/gemini";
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

    // Auth scope isolation in response cache (using model response, since fallbacks are not permanently cached)
    setMockLanguageModel({
      availability: async () => "available",
      create: async () => ({
        prompt: async () => "Focus on faster issue triage.",
        destroy: () => undefined,
      }),
    });
    const anonModel = await runAssistantTurn({
      question: "how can this repository improve?",
      analysis,
      health: sampleHealth,
      authScope: "public",
      signal: new AbortController().signal,
    });
    expect(anonModel.metrics.cacheHit).toBe(false);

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
    expect(authHit.metrics.originalSource).toBe("browser-model");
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

    // Gemini model unavailable (404) on both primary and fallback models
    generateContentStreamMock.mockRejectedValueOnce(
      Object.assign(new Error("Model not found"), { status: 404 }),
    );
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
    expect(unavailableRes.status).toBe(404);

    // Gemini network failure (across primary, retry, and fallback)
    generateContentStreamMock.mockRejectedValueOnce(new Error("fetch failed: ECONNRESET"));
    generateContentStreamMock.mockRejectedValueOnce(new Error("fetch failed: ECONNRESET"));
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

describe("Phase 2B.2 Gemini reliability, follow-ups, formatting, and payload normalization", () => {
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
    resetGeminiCircuitBreakers();
    assistantResponseCache.clear();
    assistantModelManager.releaseSession();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses ThinkingLevel.MINIMAL for Gemini 3.x and thinkingBudget 0 only for Gemini 2.x", () => {
    expect(buildThinkingConfig("gemini-3.8-flash")).toEqual({
      thinkingLevel: ThinkingLevel.MINIMAL,
      includeThoughts: false,
    });
    expect(buildThinkingConfig("gemini-2.5-flash")).toEqual({
      thinkingBudget: 0,
      includeThoughts: false,
    });
    expect(buildThinkingConfig("custom-model")).toBeUndefined();
  });

  it("TEST A & B: resolves contextual follow-ups and preserves explicit formatting requests", async () => {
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

    // Follow-up "Why?" must be classified as follow_up when history exists (never health_score)
    const whyClassified = classifyIntent("Why?", true);
    expect(whyClassified.intent).toBe("follow_up");

    // Follow-up fallback resolves against prior contribution recommendation rather than health breakdown
    const whyResult = await runAssistantTurn({
      question: "Why?",
      analysis,
      health: healthy,
      recentTurns: [
        { role: "user", text: "Is this project worth contributing to?" },
        { role: "assistant", text: "Yes, I would recommend contributing to vercel/next.js." },
      ],
      disableExternalProvider: true,
      signal: new AbortController().signal,
    });
    expect(whyResult.text).toContain("That recommendation for **vercel/next.js** is based on");
    expect(whyResult.metrics.responseSource).toBe("fallback");

    // Formatting constraint + risk question must NOT return a generic contribution recommendation
    const formattedRisk = classifyIntent(
      "In exactly two sentences, explain the biggest risk for a first-time contributor using the report.",
      false,
    );
    expect(formattedRisk.intent).toBe("analytical_explanation");
    expect(formattedRisk.hasFormattingConstraint).toBe(true);
    expect(formattedRisk.decisionType).toBe("contribution_risks");

    const riskTurn = await runAssistantTurn({
      question:
        "In exactly two sentences, explain the biggest risk for a first-time contributor using the report.",
      analysis,
      health: healthy,
      disableExternalProvider: true,
      signal: new AbortController().signal,
    });
    expect(riskTurn.verdict).toBeUndefined();
    expect(riskTurn.text).not.toContain("Yes, I would recommend contributing");

    for (const prompt of [
      "Explain this project in one sentence.",
      "Give me three weaknesses.",
      "Explain the biggest risk in two sentences.",
      "Summarize everything in 20 words.",
    ]) {
      const c = classifyIntent(prompt, false);
      expect(c.intent).toBe("analytical_explanation");
      expect(c.hasFormattingConstraint).toBe(true);
    }
  });

  it("TEST C & D: differentiates five recommendation types and routes factual metrics locally", async () => {
    const analysis = makeSampleAnalysis("facebook/react");
    const healthy: HealthScore = {
      score: 90,
      coverage: 100,
      metrics: [
        { key: "activity", label: "Commit activity", score: 100, weight: 0.2, explanation: "Active" },
        { key: "responsiveness", label: "Issue responsiveness", score: 80, weight: 0.2, explanation: "Good" },
        { key: "issueResolution", label: "Issue resolution", score: 85, weight: 0.15, explanation: "Good" },
        { key: "contributors", label: "Contributor activity", score: 95, weight: 0.15, explanation: "Broad" },
        { key: "releases", label: "Release recency", score: 90, weight: 0.15, explanation: "Recent" },
        { key: "engagement", label: "Community engagement", score: 95, weight: 0.15, explanation: "High" },
      ],
    };

    const responses = await Promise.all(
      [
        "Should I contribute?",
        "Should I learn this framework?",
        "Should I use this in production?",
        "Is this project dying?",
        "Is it beginner-friendly?",
      ].map((q) =>
        runAssistantTurn({
          question: q,
          analysis,
          health: healthy,
          disableExternalProvider: true,
          signal: new AbortController().signal,
        }),
      ),
    );
    const uniqueTexts = new Set(responses.map((r) => r.text));
    expect(uniqueTexts.size).toBe(5);

    for (const factual of [
      "How many stars?",
      "How many commits in the last 12 weeks?",
      "What is the health score?",
      "What is the bus factor?",
      "What is the median PR merge time?",
    ]) {
      const r = await runAssistantTurn({
        question: factual,
        analysis,
        health: healthy,
        signal: new AbortController().signal,
      });
      expect(r.metrics.responseSource).toBe("report");
    }
  });

  it("TEST E & F: normalizes 320/321/612/1000/3000-char histories, handles invalid keys, and recovers", async () => {
    const sentence =
      "Yes, I would recommend contributing to vercel/next.js because activity is high. ";
    for (const len of [320, 321, 612, 1000, 3000]) {
      const longMsg = sentence.repeat(Math.ceil(len / sentence.length)).slice(0, len);
      const condensed = condenseTurnText(longMsg, 1200);
      expect(condensed.length).toBeLessThanOrEqual(1200);

      process.env.GEMINI_API_KEY = "AIza_test_dummy";
      generateContentStreamMock.mockImplementationOnce(async () => ({
        async *[Symbol.asyncIterator]() {
          yield { text: "Followed up with full context." };
        },
      }));

      const res = await assistantPost(
        new Request("http://localhost/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": `10.1.0.${len % 200}` },
          body: JSON.stringify({
            repository: "vercel/next.js",
            question: "Why?",
            reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
            recentTurns: [
              { role: "user", text: "Is this project worth contributing to?" },
              { role: "assistant", text: longMsg },
            ],
          }),
        }),
      );
      expect(res.status).toBe(200);
    }

    // Multiple consecutive long responses stay bounded under total history budget
    const multiTurns = normalizeConversationTurns(
      Array.from({ length: 8 }, (_, idx) => ({
        role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
        text: `${sentence.repeat(12)} Turn ${idx}.`,
      })),
    );
    expect(multiTurns.length).toBeLessThanOrEqual(6);
    expect(multiTurns.reduce((sum, t) => sum + t.text.length, 0)).toBeLessThanOrEqual(3600);

    // Invalid API key returns 401
    generateContentStreamMock.mockRejectedValueOnce(
      Object.assign(new Error("API_KEY_INVALID"), { status: 401 }),
    );
    const invalidKeyRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.1.0.210" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "What is the biggest risk?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(invalidKeyRes.status).toBe(401);

    // Repository isolation across vercel/next.js -> facebook/react -> vercel/next.js
    const nextRepo = makeSampleAnalysis("vercel/next.js");
    const reactRepo = makeSampleAnalysis("facebook/react");
    const h: HealthScore = {
      score: 90,
      coverage: 100,
      metrics: [
        { key: "activity", label: "Commit activity", score: 90, weight: 1, explanation: "Active" },
      ],
    };
    const nextCtx = buildQuestionContext({
      question: "What is the biggest risk?",
      intent: "analytical_explanation",
      analysis: nextRepo,
      health: h,
      recentTurns: [],
    });
    const reactCtx = buildQuestionContext({
      question: "Why?",
      intent: "follow_up",
      analysis: reactRepo,
      health: h,
      recentTurns: [{ role: "user", text: "Is facebook/react worth contributing to?" }],
    });
    expect(reactCtx.contextJson).toContain("facebook/react");
    expect(reactCtx.contextJson).not.toContain("vercel/next.js");
    expect(nextCtx.contextJson).toContain("vercel/next.js");
  });

  it("retries primary once on 503, fails over to Flash-Lite, trips circuit breaker, and cancels cleanly", async () => {
    process.env.GEMINI_API_KEY = "AIza_test_dummy";
    resetGeminiCircuitBreakers();

    // 1. Primary 503 once -> retry succeeds on primary
    let callCount = 0;
    generateContentStreamMock.mockImplementation(async (req: { model: string }) => {
      callCount += 1;
      if (callCount === 1) {
        throw Object.assign(new Error("503 Service Unavailable"), { status: 503 });
      }
      return {
        async *[Symbol.asyncIterator]() {
          yield { text: `Recovered on ${req.model}` };
        },
      };
    });

    const retrySuccess = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.2.0.1" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "What is the biggest risk?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(retrySuccess.status).toBe(200);
    expect(retrySuccess.headers.get("x-pulse-model")).toBe(DEFAULT_GEMINI_MODEL);
    expect(retrySuccess.headers.get("x-pulse-retries")).toBe("1");
    expect(retrySuccess.headers.get("x-pulse-failovers")).toBe("0");
    expect(await retrySuccess.text()).toContain(`Recovered on ${DEFAULT_GEMINI_MODEL}`);

    // 2. Primary 503 twice -> fails over to secondary Flash-Lite model
    generateContentStreamMock.mockReset();
    generateContentStreamMock.mockImplementation(async (req: { model: string }) => {
      if (req.model === DEFAULT_GEMINI_MODEL) {
        throw Object.assign(new Error("503 Service Unavailable"), { status: 503 });
      }
      return {
        async *[Symbol.asyncIterator]() {
          yield { text: `Served by ${req.model}` };
        },
      };
    });

    const failoverRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.2.0.2" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "What is the biggest risk?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(failoverRes.status).toBe(200);
    expect(failoverRes.headers.get("x-pulse-model")).toBe(DEFAULT_GEMINI_FALLBACK_MODEL);
    expect(failoverRes.headers.get("x-pulse-retries")).toBe("1");
    expect(failoverRes.headers.get("x-pulse-failovers")).toBe("1");
    expect(await failoverRes.text()).toContain(`Served by ${DEFAULT_GEMINI_FALLBACK_MODEL}`);

    // 3. After 2 failures on primary, 1 more failure opens the primary circuit breaker
    // Next request skips primary completely (0 retries) and uses Flash-Lite directly
    const secondFailover = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.2.0.3" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "What is the biggest risk?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(secondFailover.status).toBe(200);
    expect(getGeminiCircuitState(DEFAULT_GEMINI_MODEL)?.consecutiveFailures).toBeGreaterThanOrEqual(3);

    generateContentStreamMock.mockClear();
    const circuitOpenRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.2.0.4" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "What is the biggest risk?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(circuitOpenRes.status).toBe(200);
    expect(circuitOpenRes.headers.get("x-pulse-model")).toBe(DEFAULT_GEMINI_FALLBACK_MODEL);
    expect(circuitOpenRes.headers.get("x-pulse-retries")).toBe("0");
    expect(circuitOpenRes.headers.get("x-pulse-failovers")).toBe("1");
    expect(generateContentStreamMock).toHaveBeenCalledTimes(1);

    // 4. Both models return 503 -> returns 503 cleanly
    resetGeminiCircuitBreakers();
    generateContentStreamMock.mockRejectedValue(
      Object.assign(new Error("503 Service Unavailable"), { status: 503 }),
    );
    const bothDownRes = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.2.0.5" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "What is the biggest risk?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(bothDownRes.status).toBe(503);

    // 5. Cancellation during retry backoff aborts immediately without calling secondary
    resetGeminiCircuitBreakers();
    generateContentStreamMock.mockReset();
    const abortController = new AbortController();
    generateContentStreamMock.mockImplementation(async () => {
      setTimeout(() => abortController.abort(), 10);
      throw Object.assign(new Error("503 Service Unavailable"), { status: 503 });
    });
    const abortedDuringRetry = await assistantPost(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        signal: abortController.signal,
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.2.0.6" },
        body: JSON.stringify({
          repository: "vercel/next.js",
          question: "What is the biggest risk?",
          reportContext: JSON.stringify({ repository: "vercel/next.js", healthScore: 92 }),
        }),
      }),
    );
    expect(abortedDuringRetry.status).toBe(503);
    expect(generateContentStreamMock).toHaveBeenCalledTimes(1);
  });
});
