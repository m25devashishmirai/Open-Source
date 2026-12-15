import type { HealthScore, RepositoryAnalysis, RepositoryArchitecture } from "@/types";
import {
  buildQuestionContext,
  estimateTokens,
  type ComparisonSummaryInput,
  type ConversationTurn,
} from "./context-builder";
import { buildInstantConversationalResponse } from "./instant-responses";
import { classifyIntent, type AssistantIntent } from "./intent-classifier";
import { assistantModelManager } from "./model-manager";
import {
  buildDeterministicRecommendation,
  extractVerdictBadge,
  type DecisionVerdict,
} from "./recommendation-engine";
import { resolveReportResponse } from "./report-resolver";
import { assistantResponseCache } from "./response-cache";

export interface AssistantMetrics {
  intent: AssistantIntent;
  path:
    | "instant"
    | "report"
    | "cache"
    | "external-stream"
    | "model-stream"
    | "model-sync"
    | "fallback";
  classificationMs: number;
  availabilityMs: number;
  sessionInitMs: number;
  contextMs: number;
  contextPayloadBytes: number;
  approxInputTokens: number;
  approxOutputTokens: number;
  timeToFirstTokenMs: number;
  totalMs: number;
  cacheHit: boolean;
  reusedSession: boolean;
}

export interface AskAssistantResult {
  text: string;
  aborted: boolean;
  verdict?: DecisionVerdict;
  errorKind?:
    | "aborted"
    | "timeout"
    | "rate_limited"
    | "unsupported"
    | "init_failed"
    | "generation_failed";
  metrics: AssistantMetrics;
}

export interface AskAssistantParams {
  question: string;
  analysis: RepositoryAnalysis | null;
  health: HealthScore | null;
  period?: number;
  authScope?: string;
  architecture?: RepositoryArchitecture | null;
  comparedSummaries?: ComparisonSummaryInput[];
  recentTurns?: ConversationTurn[];
  signal: AbortSignal;
  slowInitFallbackMs?: number;
  disableExternalProvider?: boolean;
  onStatus?: (status: string) => void;
  onStreamChunk?: (accumulatedText: string) => void;
}

const DEFAULT_SLOW_INIT_FALLBACK_MS = 4500;

async function streamFromExternalApi(params: {
  repository: string;
  question: string;
  reportContext: string;
  recentTurns: ConversationTurn[];
  signal: AbortSignal;
  onFirstToken: () => void;
  onChunk: (accumulated: string) => void;
}): Promise<
  | { kind: "ok"; text: string }
  | { kind: "unavailable"; rateLimited?: boolean }
  | { kind: "interrupted"; partialText: string }
> {
  if (typeof fetch !== "function" || typeof window === "undefined") {
    return { kind: "unavailable" };
  }

  let response: Response;
  try {
    response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repository: params.repository,
        question: params.question,
        reportContext: params.reportContext,
        recentTurns: params.recentTurns.slice(-4),
      }),
      signal: params.signal,
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 429) {
    return { kind: "unavailable", rateLimited: true };
  }
  if (!response.ok || !response.body) {
    return { kind: "unavailable" };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let accumulated = "";
  let gotFirst = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        const tail = decoder.decode();
        if (tail) buffer += tail;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload) continue;
        try {
          const event = JSON.parse(payload) as {
            delta?: string;
            done?: boolean;
            error?: string;
          };
          if (event.error) {
            return accumulated
              ? { kind: "interrupted", partialText: accumulated }
              : { kind: "unavailable" };
          }
          if (event.delta) {
            if (!gotFirst) {
              gotFirst = true;
              params.onFirstToken();
            }
            accumulated += event.delta;
            params.onChunk(accumulated);
          }
          if (event.done) {
            return { kind: "ok", text: accumulated };
          }
        } catch {
          // Ignore malformed SSE comment lines
        }
      }
    }
    return accumulated ? { kind: "ok", text: accumulated } : { kind: "unavailable" };
  } catch {
    if (params.signal.aborted) {
      throw new Error("ABORTED");
    }
    return accumulated
      ? { kind: "interrupted", partialText: accumulated }
      : { kind: "unavailable" };
  } finally {
    reader.releaseLock();
  }
}

export async function runAssistantTurn(params: AskAssistantParams): Promise<AskAssistantResult> {
  const totalStart = typeof performance !== "undefined" ? performance.now() : Date.now();
  const {
    question,
    analysis,
    health,
    period = 12,
    authScope = "public",
    architecture = null,
    comparedSummaries,
    recentTurns = [],
    signal,
    slowInitFallbackMs = DEFAULT_SLOW_INIT_FALLBACK_MS,
    disableExternalProvider = false,
    onStatus,
    onStreamChunk,
  } = params;

  const classified = classifyIntent(question, recentTurns.length > 0);
  const nowMs = () =>
    Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - totalStart);

  const makeMetrics = (
    partial: Omit<AssistantMetrics, "intent" | "classificationMs" | "totalMs">,
  ): AssistantMetrics => ({
    intent: classified.intent,
    classificationMs: classified.classificationMs,
    totalMs: nowMs(),
    ...partial,
  });

  const buildOfflineFallback = () => {
    if (!analysis || !health) {
      return "Select or analyze a GitHub repository first so I can answer using its Pulse report.";
    }
    if (classified.intent === "decision_recommendation" && classified.decisionType) {
      return buildDeterministicRecommendation(classified.decisionType, analysis, health);
    }
    return resolveReportResponse(classified.questionText, classified.metricKey, analysis, health);
  };

  // Tier 1: Instant conversational turns (greetings, farewell, gratitude, help, unsupported)
  if (
    classified.intent === "greeting" ||
    classified.intent === "farewell" ||
    classified.intent === "gratitude" ||
    classified.intent === "help" ||
    classified.intent === "unsupported"
  ) {
    const text = buildInstantConversationalResponse(
      classified.intent,
      analysis?.repository.full_name,
    );
    return {
      text,
      aborted: false,
      metrics: makeMetrics({
        path: "instant",
        availabilityMs: 0,
        sessionInitMs: 0,
        contextMs: 0,
        contextPayloadBytes: 0,
        approxInputTokens: 0,
        approxOutputTokens: estimateTokens(text),
        timeToFirstTokenMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      }),
    };
  }

  if (!analysis || !health) {
    const text =
      "Select or analyze a GitHub repository first so I can answer using its Pulse report.";
    return {
      text,
      aborted: false,
      metrics: makeMetrics({
        path: "instant",
        availabilityMs: 0,
        sessionInitMs: 0,
        contextMs: 0,
        contextPayloadBytes: 0,
        approxInputTokens: 0,
        approxOutputTokens: estimateTokens(text),
        timeToFirstTokenMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      }),
    };
  }

  // Tier 2: Direct factual metric lookup -> instant deterministic report answer
  if (classified.intent === "direct_metric") {
    const text = resolveReportResponse(
      classified.questionText,
      classified.metricKey,
      analysis,
      health,
    );
    return {
      text,
      aborted: false,
      metrics: makeMetrics({
        path: "report",
        availabilityMs: 0,
        sessionInitMs: 0,
        contextMs: 0,
        contextPayloadBytes: 0,
        approxInputTokens: 0,
        approxOutputTokens: estimateTokens(text),
        timeToFirstTokenMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      }),
    };
  }

  // Response cache for repeatable analytical/decision/summary questions
  const comparisonFingerprint =
    comparedSummaries && comparedSummaries.length > 1
      ? comparedSummaries.map((c) => c.repository.toLowerCase()).sort().join(",")
      : "";

  const cacheKey =
    classified.intent !== "follow_up"
      ? assistantResponseCache.buildKey({
          repository: analysis.repository.full_name,
          analyzedAt: analysis.analyzedAt,
          period,
          authScope,
          comparisonFingerprint,
          normalizedQuestion: classified.normalizedText,
        })
      : null;

  if (cacheKey) {
    const cached = assistantResponseCache.get(cacheKey);
    if (cached) {
      return {
        text: cached.text,
        aborted: false,
        verdict:
          classified.intent === "decision_recommendation"
            ? extractVerdictBadge(cached.text)
            : undefined,
        metrics: makeMetrics({
          path: "cache",
          availabilityMs: 0,
          sessionInitMs: 0,
          contextMs: 0,
          contextPayloadBytes: 0,
          approxInputTokens: 0,
          approxOutputTokens: estimateTokens(cached.text),
          timeToFirstTokenMs: nowMs(),
          cacheHit: true,
          reusedSession: false,
        }),
      };
    }
  }

  const { prompt, contextJson, contextMs, contextPayloadBytes, approxInputTokens } =
    buildQuestionContext({
      question: classified.questionText,
      intent: classified.intent,
      analysis,
      health,
      recentTurns,
      architecture,
      comparedSummaries,
    });

  // Tier 3: External Server-Side AI Provider (/api/assistant)
  let externalRateLimited = false;
  if (!disableExternalProvider) {
    onStatus?.("Analyzing repository...");
    let firstExternalTokenMs = 0;
    try {
      const extResult = await streamFromExternalApi({
        repository: analysis.repository.full_name,
        question: classified.questionText,
        reportContext: contextJson,
        recentTurns,
        signal,
        onFirstToken: () => {
          firstExternalTokenMs = nowMs();
          onStatus?.("");
        },
        onChunk: (acc) => onStreamChunk?.(acc),
      });

      if (signal.aborted) {
        return {
          text: "",
          aborted: true,
          errorKind: "aborted",
          metrics: makeMetrics({
            path: "external-stream",
            availabilityMs: 0,
            sessionInitMs: 0,
            contextMs,
            contextPayloadBytes,
            approxInputTokens,
            approxOutputTokens: 0,
            timeToFirstTokenMs: 0,
            cacheHit: false,
            reusedSession: false,
          }),
        };
      }

      if (extResult.kind === "ok" && extResult.text.trim()) {
        const finalText = extResult.text.trim();
        if (cacheKey) assistantResponseCache.set(cacheKey, finalText, "model");
        return {
          text: finalText,
          aborted: false,
          verdict:
            classified.intent === "decision_recommendation"
              ? extractVerdictBadge(finalText)
              : undefined,
          metrics: makeMetrics({
            path: "external-stream",
            availabilityMs: 0,
            sessionInitMs: 0,
            contextMs,
            contextPayloadBytes,
            approxInputTokens,
            approxOutputTokens: estimateTokens(finalText),
            timeToFirstTokenMs: firstExternalTokenMs || nowMs(),
            cacheHit: false,
            reusedSession: false,
          }),
        };
      }

      if (extResult.kind === "interrupted") {
        const preserved = `${extResult.partialText.trim()}\n\n*Stream interrupted before completion. You can retry to generate a full response.*`;
        return {
          text: preserved,
          aborted: false,
          verdict:
            classified.intent === "decision_recommendation"
              ? extractVerdictBadge(preserved)
              : undefined,
          errorKind: "generation_failed",
          metrics: makeMetrics({
            path: "external-stream",
            availabilityMs: 0,
            sessionInitMs: 0,
            contextMs,
            contextPayloadBytes,
            approxInputTokens,
            approxOutputTokens: estimateTokens(preserved),
            timeToFirstTokenMs: firstExternalTokenMs || nowMs(),
            cacheHit: false,
            reusedSession: false,
          }),
        };
      }

      if (extResult.kind === "unavailable" && extResult.rateLimited) {
        externalRateLimited = true;
      }
    } catch {
      if (signal.aborted) {
        return {
          text: "",
          aborted: true,
          errorKind: "aborted",
          metrics: makeMetrics({
            path: "external-stream",
            availabilityMs: 0,
            sessionInitMs: 0,
            contextMs,
            contextPayloadBytes,
            approxInputTokens,
            approxOutputTokens: 0,
            timeToFirstTokenMs: 0,
            cacheHit: false,
            reusedSession: false,
          }),
        };
      }
    }
  }

  // Tier 4: Browser-based LanguageModel fallback
  onStatus?.("Checking on-device model...");
  const availability = await assistantModelManager.checkAvailability();
  if (signal.aborted) {
    return {
      text: "",
      aborted: true,
      errorKind: "aborted",
      metrics: makeMetrics({
        path: "fallback",
        availabilityMs: availability.durationMs,
        sessionInitMs: 0,
        contextMs,
        contextPayloadBytes,
        approxInputTokens,
        approxOutputTokens: 0,
        timeToFirstTokenMs: 0,
        cacheHit: false,
        reusedSession: false,
      }),
    };
  }

  if (availability.state !== "available") {
    // Tier 5: Intelligent deterministic offline fallback
    const fallbackText = buildOfflineFallback();
    if (cacheKey && !externalRateLimited) {
      assistantResponseCache.set(cacheKey, fallbackText, "report");
    }
    return {
      text: fallbackText,
      aborted: false,
      verdict:
        classified.intent === "decision_recommendation"
          ? extractVerdictBadge(fallbackText)
          : undefined,
      errorKind: externalRateLimited
        ? "rate_limited"
        : availability.state === "unsupported"
          ? "unsupported"
          : undefined,
      metrics: makeMetrics({
        path: "fallback",
        availabilityMs: availability.durationMs,
        sessionInitMs: 0,
        contextMs,
        contextPayloadBytes,
        approxInputTokens: 0,
        approxOutputTokens: estimateTokens(fallbackText),
        timeToFirstTokenMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      }),
    };
  }

  onStatus?.("Generating response...");
  const repoKey = `${authScope}::${analysis.repository.full_name.toLowerCase()}`;

  let receivedChunk = false;
  let lastStreamedText = "";
  let slowTimer: ReturnType<typeof setTimeout> | null = null;
  let timedOutFallback = false;

  const fallbackRace = new Promise<null>((resolve) => {
    slowTimer = setTimeout(() => {
      if (!receivedChunk && !signal.aborted) {
        timedOutFallback = true;
        resolve(null);
      }
    }, slowInitFallbackMs);
  });

  try {
    const genPromise = assistantModelManager.generate({
      repoKey,
      prompt,
      signal,
      onChunk: (acc) => {
        receivedChunk = true;
        lastStreamedText = acc;
        if (slowTimer) {
          clearTimeout(slowTimer);
          slowTimer = null;
        }
        onStatus?.("");
        onStreamChunk?.(acc);
      },
    });

    const raceResult = await Promise.race([genPromise, fallbackRace]);
    if (slowTimer) clearTimeout(slowTimer);

    if (signal.aborted) {
      return {
        text: "",
        aborted: true,
        errorKind: "aborted",
        metrics: makeMetrics({
          path: "fallback",
          availabilityMs: availability.durationMs,
          sessionInitMs: 0,
          contextMs,
          contextPayloadBytes,
          approxInputTokens,
          approxOutputTokens: 0,
          timeToFirstTokenMs: 0,
          cacheHit: false,
          reusedSession: false,
        }),
      };
    }

    if (raceResult === null && timedOutFallback) {
      const fallbackText = buildOfflineFallback();
      return {
        text: fallbackText,
        aborted: false,
        verdict:
          classified.intent === "decision_recommendation"
            ? extractVerdictBadge(fallbackText)
            : undefined,
        errorKind: "timeout",
        metrics: makeMetrics({
          path: "fallback",
          availabilityMs: availability.durationMs,
          sessionInitMs: 0,
          contextMs,
          contextPayloadBytes,
          approxInputTokens,
          approxOutputTokens: estimateTokens(fallbackText),
          timeToFirstTokenMs: nowMs(),
          cacheHit: false,
          reusedSession: false,
        }),
      };
    }

    if (raceResult) {
      const finalText = raceResult.text.trim();
      if (cacheKey && finalText) {
        assistantResponseCache.set(cacheKey, finalText, "model");
      }
      return {
        text: finalText,
        aborted: false,
        verdict:
          classified.intent === "decision_recommendation"
            ? extractVerdictBadge(finalText)
            : undefined,
        metrics: makeMetrics({
          path: raceResult.streamed ? "model-stream" : "model-sync",
          availabilityMs: availability.durationMs,
          sessionInitMs: raceResult.sessionInitMs,
          contextMs,
          contextPayloadBytes,
          approxInputTokens,
          approxOutputTokens: estimateTokens(finalText),
          timeToFirstTokenMs: raceResult.timeToFirstTokenMs,
          cacheHit: false,
          reusedSession: raceResult.reusedSession,
        }),
      };
    }
  } catch {
    if (slowTimer) clearTimeout(slowTimer);
    if (signal.aborted) {
      return {
        text: "",
        aborted: true,
        errorKind: "aborted",
        metrics: makeMetrics({
          path: "fallback",
          availabilityMs: availability.durationMs,
          sessionInitMs: 0,
          contextMs,
          contextPayloadBytes,
          approxInputTokens,
          approxOutputTokens: 0,
          timeToFirstTokenMs: 0,
          cacheHit: false,
          reusedSession: false,
        }),
      };
    }
    if (receivedChunk && lastStreamedText.trim()) {
      const preserved = `${lastStreamedText.trim()}\n\n*Stream interrupted before completion. You can retry to generate a full response.*`;
      return {
        text: preserved,
        aborted: false,
        verdict:
          classified.intent === "decision_recommendation"
            ? extractVerdictBadge(preserved)
            : undefined,
        errorKind: "generation_failed",
        metrics: makeMetrics({
          path: "model-stream",
          availabilityMs: availability.durationMs,
          sessionInitMs: 0,
          contextMs,
          contextPayloadBytes,
          approxInputTokens,
          approxOutputTokens: estimateTokens(preserved),
          timeToFirstTokenMs: nowMs(),
          cacheHit: false,
          reusedSession: false,
        }),
      };
    }
  }

  // Tier 5 final fallback
  const fallbackText = buildOfflineFallback();
  return {
    text: fallbackText,
    aborted: false,
    verdict:
      classified.intent === "decision_recommendation"
        ? extractVerdictBadge(fallbackText)
        : undefined,
    errorKind: "generation_failed",
    metrics: makeMetrics({
      path: "fallback",
      availabilityMs: availability.durationMs,
      sessionInitMs: 0,
      contextMs,
      contextPayloadBytes,
      approxInputTokens: 0,
      approxOutputTokens: estimateTokens(fallbackText),
      timeToFirstTokenMs: nowMs(),
      cacheHit: false,
      reusedSession: false,
    }),
  };
}
