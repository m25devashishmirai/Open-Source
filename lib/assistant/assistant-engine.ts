import type { HealthScore, RepositoryAnalysis } from "@/types";
import { buildQuestionContext, type ConversationTurn } from "./context-builder";
import { buildInstantConversationalResponse } from "./instant-responses";
import { classifyIntent, type AssistantIntent } from "./intent-classifier";
import { assistantModelManager } from "./model-manager";
import { resolveReportResponse } from "./report-resolver";
import { assistantResponseCache } from "./response-cache";

export interface AssistantMetrics {
  intent: AssistantIntent;
  path: "instant" | "report" | "cache" | "model-stream" | "model-sync" | "fallback";
  classificationMs: number;
  availabilityMs: number;
  sessionInitMs: number;
  contextMs: number;
  timeToFirstTokenMs: number;
  totalMs: number;
  cacheHit: boolean;
  reusedSession: boolean;
}

export interface AskAssistantResult {
  text: string;
  aborted: boolean;
  errorKind?: "aborted" | "timeout" | "unsupported" | "init_failed" | "generation_failed";
  metrics: AssistantMetrics;
}

export interface AskAssistantParams {
  question: string;
  analysis: RepositoryAnalysis | null;
  health: HealthScore | null;
  period?: number;
  recentTurns?: ConversationTurn[];
  signal: AbortSignal;
  slowInitFallbackMs?: number;
  onStatus?: (status: string) => void;
  onStreamChunk?: (accumulatedText: string) => void;
}

const DEFAULT_SLOW_INIT_FALLBACK_MS = 4500;

export async function runAssistantTurn(params: AskAssistantParams): Promise<AskAssistantResult> {
  const totalStart = typeof performance !== "undefined" ? performance.now() : Date.now();
  const {
    question,
    analysis,
    health,
    period = 12,
    recentTurns = [],
    signal,
    slowInitFallbackMs = DEFAULT_SLOW_INIT_FALLBACK_MS,
    onStatus,
    onStreamChunk,
  } = params;

  const classified = classifyIntent(question, recentTurns.length > 0);
  const nowMs = () =>
    Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - totalStart);

  // 1. Instant conversational turns (greetings, farewell, gratitude, help, unsupported)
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
      metrics: {
        intent: classified.intent,
        path: "instant",
        classificationMs: classified.classificationMs,
        availabilityMs: 0,
        sessionInitMs: 0,
        contextMs: 0,
        timeToFirstTokenMs: nowMs(),
        totalMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      },
    };
  }

  if (!analysis || !health) {
    const text =
      "Select or analyze a GitHub repository first so I can answer using its Pulse report.";
    return {
      text,
      aborted: false,
      metrics: {
        intent: classified.intent,
        path: "instant",
        classificationMs: classified.classificationMs,
        availabilityMs: 0,
        sessionInitMs: 0,
        contextMs: 0,
        timeToFirstTokenMs: nowMs(),
        totalMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      },
    };
  }

  // 2. Direct factual metric lookup -> instant deterministic report answer (< 200ms)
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
      metrics: {
        intent: classified.intent,
        path: "report",
        classificationMs: classified.classificationMs,
        availabilityMs: 0,
        sessionInitMs: 0,
        contextMs: 0,
        timeToFirstTokenMs: nowMs(),
        totalMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      },
    };
  }

  // 3. Response cache for repeatable analytical/summary questions (skip context-dependent follow-ups)
  const cacheKey =
    classified.intent !== "follow_up"
      ? assistantResponseCache.buildKey({
          repository: analysis.repository.full_name,
          analyzedAt: analysis.analyzedAt,
          period,
          normalizedQuestion: classified.normalizedText,
        })
      : null;

  if (cacheKey) {
    const cached = assistantResponseCache.get(cacheKey);
    if (cached) {
      return {
        text: cached.text,
        aborted: false,
        metrics: {
          intent: classified.intent,
          path: "cache",
          classificationMs: classified.classificationMs,
          availabilityMs: 0,
          sessionInitMs: 0,
          contextMs: 0,
          timeToFirstTokenMs: nowMs(),
          totalMs: nowMs(),
          cacheHit: true,
          reusedSession: false,
        },
      };
    }
  }

  // 4. Analytical / summary / follow-up / complex reasoning -> check on-device model lazily
  onStatus?.("Checking on-device model...");
  const availability = await assistantModelManager.checkAvailability();
  if (signal.aborted) {
    return {
      text: "",
      aborted: true,
      errorKind: "aborted",
      metrics: {
        intent: classified.intent,
        path: "fallback",
        classificationMs: classified.classificationMs,
        availabilityMs: availability.durationMs,
        sessionInitMs: 0,
        contextMs: 0,
        timeToFirstTokenMs: 0,
        totalMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      },
    };
  }

  if (availability.state !== "available") {
    const text = resolveReportResponse(
      classified.questionText,
      classified.metricKey,
      analysis,
      health,
    );
    if (cacheKey) assistantResponseCache.set(cacheKey, text, "report");
    return {
      text,
      aborted: false,
      errorKind: availability.state === "unsupported" ? "unsupported" : undefined,
      metrics: {
        intent: classified.intent,
        path: "report",
        classificationMs: classified.classificationMs,
        availabilityMs: availability.durationMs,
        sessionInitMs: 0,
        contextMs: 0,
        timeToFirstTokenMs: nowMs(),
        totalMs: nowMs(),
        cacheHit: false,
        reusedSession: false,
      },
    };
  }

  const { prompt, contextMs } = buildQuestionContext({
    question: classified.questionText,
    intent: classified.intent,
    analysis,
    health,
    recentTurns,
  });

  onStatus?.("Generating response...");
  const repoKey = analysis.repository.full_name.toLowerCase();

  let receivedChunk = false;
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
        metrics: {
          intent: classified.intent,
          path: "fallback",
          classificationMs: classified.classificationMs,
          availabilityMs: availability.durationMs,
          sessionInitMs: 0,
          contextMs,
          timeToFirstTokenMs: 0,
          totalMs: nowMs(),
          cacheHit: false,
          reusedSession: false,
        },
      };
    }

    if (raceResult === null && timedOutFallback) {
      const text = resolveReportResponse(
        classified.questionText,
        classified.metricKey,
        analysis,
        health,
      );
      return {
        text,
        aborted: false,
        errorKind: "timeout",
        metrics: {
          intent: classified.intent,
          path: "fallback",
          classificationMs: classified.classificationMs,
          availabilityMs: availability.durationMs,
          sessionInitMs: 0,
          contextMs,
          timeToFirstTokenMs: nowMs(),
          totalMs: nowMs(),
          cacheHit: false,
          reusedSession: false,
        },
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
        metrics: {
          intent: classified.intent,
          path: raceResult.streamed ? "model-stream" : "model-sync",
          classificationMs: classified.classificationMs,
          availabilityMs: availability.durationMs,
          sessionInitMs: raceResult.sessionInitMs,
          contextMs,
          timeToFirstTokenMs: raceResult.timeToFirstTokenMs,
          totalMs: nowMs(),
          cacheHit: false,
          reusedSession: raceResult.reusedSession,
        },
      };
    }
  } catch {
    if (slowTimer) clearTimeout(slowTimer);
    if (signal.aborted) {
      return {
        text: "",
        aborted: true,
        errorKind: "aborted",
        metrics: {
          intent: classified.intent,
          path: "fallback",
          classificationMs: classified.classificationMs,
          availabilityMs: availability.durationMs,
          sessionInitMs: 0,
          contextMs,
          timeToFirstTokenMs: 0,
          totalMs: nowMs(),
          cacheHit: false,
          reusedSession: false,
        },
      };
    }
  }

  // Model failed or returned empty -> instant deterministic report fallback
  const fallbackText = resolveReportResponse(
    classified.questionText,
    classified.metricKey,
    analysis,
    health,
  );
  return {
    text: fallbackText,
    aborted: false,
    errorKind: "generation_failed",
    metrics: {
      intent: classified.intent,
      path: "fallback",
      classificationMs: classified.classificationMs,
      availabilityMs: availability.durationMs,
      sessionInitMs: 0,
      contextMs,
      timeToFirstTokenMs: nowMs(),
      totalMs: nowMs(),
      cacheHit: false,
      reusedSession: false,
    },
  };
}
