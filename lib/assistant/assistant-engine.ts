import type {
  HealthScore,
  IssueComment,
  IssueDetail,
  IssueSourceContext,
  IssueSummary,
  RepositoryAnalysis,
  RepositoryArchitecture,
} from "@/types";
import {
  buildQuestionContext,
  estimateTokens,
  resolveOutputTokenBudget,
  type ComparisonSummaryInput,
  type ConversationTurn,
} from "./context-builder";
import { normalizeConversationTurns } from "./conversation";
import { buildInstantConversationalResponse } from "./instant-responses";
import { classifyIntent, type AssistantIntent, type IssueSolverIntent } from "./intent-classifier";
import {
  alignRecommendedOrder,
  buildIndividualIssueFallback,
  buildIssueComparisonFallback,
  fetchIssueCandidates,
  fetchIssueDiscussionContext,
  fetchIssueSourceContextClient,
  formatIssueDiscoveryFallback,
  isIssueDiscoveryQuestion,
  parseIssueDiscoverySpec,
  resolveOrdinalIssue,
} from "./issue-intelligence";
import { assistantModelManager } from "./model-manager";
import {
  buildContextualFollowUpFallback,
  buildDeterministicRecommendation,
  extractVerdictBadge,
  type DecisionVerdict,
} from "./recommendation-engine";
import { resolveReportResponse } from "./report-resolver";
import { assistantResponseCache, type CacheOriginalSource } from "./response-cache";

export type ResponseSource =
  | "instant"
  | "report"
  | "gemini"
  | "browser-model"
  | "fallback"
  | "cache";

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
  responseSource: ResponseSource;
  originalSource?: CacheOriginalSource;
  providerName?: string;
  providerModel?: string;
  providerStatus?: number;
  fallbackReason?: string;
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
  truncated?: boolean;
  verdict?: DecisionVerdict;
  recommendedIssues?: IssueSummary[];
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
  attachedIssue?: IssueDetail | null;
  recommendedIssues?: IssueSummary[];
  recentTurns?: ConversationTurn[];
  signal: AbortSignal;
  slowInitFallbackMs?: number;
  disableExternalProvider?: boolean;
  onStatus?: (status: string) => void;
  onStreamChunk?: (accumulatedText: string) => void;
}

const DEFAULT_SLOW_INIT_FALLBACK_MS = 4500;
const sourceContextCache = new Map<string, IssueSourceContext>();

function needsSourceRetrieval(solverIntent?: IssueSolverIntent): boolean {
  return (
    solverIntent === "generate_fix" ||
    solverIntent === "generate_tests" ||
    solverIntent === "find_relevant_files" ||
    solverIntent === "explain_existing_code" ||
    solverIntent === "explain_root_cause" ||
    solverIntent === "guide_implementation" ||
    solverIntent === "how_to_run_tests" ||
    solverIntent === "prepare_pr"
  );
}

function hasUnclosedCodeFence(text: string): boolean {
  const matches = text.match(/```/g);
  return Boolean(matches && matches.length % 2 === 1);
}

async function streamFromExternalApi(params: {
  repository: string;
  question: string;
  reportContext: string;
  maxTokens: number;
  recentTurns: ConversationTurn[];
  signal: AbortSignal;
  onFirstToken: () => void;
  onChunk: (accumulated: string) => void;
}): Promise<
  | { kind: "ok"; text: string; providerName?: string; providerModel?: string; status: number }
  | {
      kind: "unavailable";
      rateLimited?: boolean;
      status?: number;
      reason?: string;
      providerName?: string;
      providerModel?: string;
    }
  | { kind: "interrupted"; partialText: string; providerName?: string; providerModel?: string }
> {
  if (typeof fetch !== "function" || typeof window === "undefined") {
    return { kind: "unavailable", reason: "no_browser_fetch" };
  }

  const normalizedTurns = normalizeConversationTurns(params.recentTurns);
  let response: Response;
  try {
    response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repository: params.repository,
        question: params.question,
        reportContext: params.reportContext,
        maxTokens: params.maxTokens,
        recentTurns: normalizedTurns,
      }),
      signal: params.signal,
    });
  } catch {
    return { kind: "unavailable", reason: "network_error" };
  }

  const providerName = response.headers.get("x-pulse-provider") || undefined;
  const providerModel = response.headers.get("x-pulse-model") || undefined;
  const headerErrorKind = response.headers.get("x-pulse-error-kind") || undefined;

  if (response.status === 429) {
    return {
      kind: "unavailable",
      rateLimited: true,
      status: 429,
      reason: headerErrorKind || "rate_limited",
      providerName,
      providerModel,
    };
  }
  if (!response.ok || !response.body) {
    return {
      kind: "unavailable",
      status: response.status,
      reason: headerErrorKind || `http_${response.status}`,
      providerName,
      providerModel,
    };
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
            return {
              kind: "ok",
              text: accumulated,
              providerName,
              providerModel,
              status: response.status,
            };
          }
        } catch {
          // Ignore malformed SSE comment lines
        }
      }
    }
    return accumulated
      ? { kind: "ok", text: accumulated, providerName, providerModel, status: response.status }
      : { kind: "unavailable", status: response.status, reason: "empty_stream", providerName, providerModel };
  } catch {
    if (params.signal.aborted) {
      throw new Error("ABORTED");
    }
    return accumulated
      ? { kind: "interrupted", partialText: accumulated, providerName, providerModel }
      : { kind: "unavailable", reason: "stream_error", providerName, providerModel };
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
    attachedIssue = null,
    recommendedIssues = [],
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
  ): AssistantMetrics => {
    const built: AssistantMetrics = {
      intent: classified.intent,
      classificationMs: classified.classificationMs,
      totalMs: nowMs(),
      ...partial,
    };
    if (process.env.NODE_ENV === "development") {
      console.debug("[pulse-ai]", {
        intent: built.intent,
        route: built.path,
        responseSource: built.responseSource,
        originalSource: built.originalSource,
        provider: built.providerName,
        model: built.providerModel,
        status: built.providerStatus,
        ttftMs: Math.round(built.timeToFirstTokenMs),
        totalMs: Math.round(built.totalMs),
        contextBytes: built.contextPayloadBytes,
        fallbackReason: built.fallbackReason,
        cacheHit: built.cacheHit,
      });
    }
    return built;
  };

  // Resolve optional issue discovery, discussion, or source code context before building prompt
  let activeIssueDetail: IssueDetail | null = attachedIssue;
  let activeIssueComments: IssueComment[] = [];
  let activeSourceContext: IssueSourceContext | null = null;
  let discoveredIssues: IssueSummary[] = [];
  let discoveryScopeNote = "";

  if (analysis && health) {
    if (!activeIssueDetail && recommendedIssues.length > 0 && /\bcompare\b/i.test(classified.questionText)) {
      // Comparison across recommended issues uses recommendedIssues directly
    } else if (!activeIssueDetail && recommendedIssues.length > 0) {
      const referenced = resolveOrdinalIssue(classified.questionText, recommendedIssues);
      if (referenced) {
        onStatus?.("Reading issue...");
        const fetched = await fetchIssueDiscussionContext(
          analysis.repository.full_name,
          referenced.number,
          signal,
        ).catch(() => ({ detail: null, comments: [] }));
        activeIssueDetail = fetched.detail ?? { ...referenced, body: referenced.bodyPreview, linkedPulls: [] };
        activeIssueComments = fetched.comments;
      }
    } else if (activeIssueDetail && activeIssueDetail.commentsCount > 0) {
      onStatus?.("Checking discussion...");
      const fetched = await fetchIssueDiscussionContext(
        analysis.repository.full_name,
        activeIssueDetail.number,
        signal,
      ).catch(() => ({ detail: null, comments: [] }));
      if (fetched.detail) activeIssueDetail = fetched.detail;
      activeIssueComments = fetched.comments;
    }

    if (activeIssueDetail && needsSourceRetrieval(classified.solverIntent) && !signal.aborted) {
      const sourceCacheKey = `${authScope}::${analysis.repository.full_name.toLowerCase()}::${activeIssueDetail.number}`;
      const cachedSource = sourceContextCache.get(sourceCacheKey);
      if (cachedSource) {
        activeSourceContext = cachedSource;
      } else {
        onStatus?.("Finding relevant files...");
        activeSourceContext = await fetchIssueSourceContextClient(
          analysis.repository.full_name,
          activeIssueDetail,
          activeIssueComments,
          signal,
        );
        if (activeSourceContext) {
          if (sourceContextCache.size >= 20) {
            const firstKey = sourceContextCache.keys().next().value;
            if (firstKey !== undefined) sourceContextCache.delete(firstKey);
          }
          sourceContextCache.set(sourceCacheKey, activeSourceContext);
        }
      }
      if (activeSourceContext && activeSourceContext.files.length > 0) {
        onStatus?.("Inspecting source code...");
      }
    }

    if (!activeIssueDetail && isIssueDiscoveryQuestion(classified.questionText)) {
      onStatus?.("Finding relevant issues...");
      const spec = parseIssueDiscoverySpec(classified.questionText);
      const discovery = await fetchIssueCandidates(
        analysis.repository.full_name,
        spec,
        signal,
      ).catch(() => ({ items: [] as IssueSummary[], scopeNote: "" }));
      discoveredIssues = discovery.items;
      discoveryScopeNote = discovery.scopeNote;
    }
  }

  const buildOfflineFallback = () => {
    if (!analysis || !health) {
      return "Select or analyze a GitHub repository first so I can answer using its Pulse report.";
    }
    if (activeIssueDetail) {
      return buildIndividualIssueFallback(
        classified.questionText,
        analysis.repository.full_name,
        activeIssueDetail,
        activeIssueComments,
        architecture,
        classified.solverIntent,
        activeSourceContext,
      );
    }
    if (recommendedIssues.length >= 2 && /\bcompare\b/i.test(classified.questionText)) {
      return buildIssueComparisonFallback(
        classified.questionText,
        analysis.repository.full_name,
        recommendedIssues,
      );
    }
    if (discoveredIssues.length > 0 || isIssueDiscoveryQuestion(classified.questionText)) {
      return formatIssueDiscoveryFallback(
        analysis.repository.full_name,
        discoveredIssues,
        discoveryScopeNote,
      );
    }
    if (classified.intent === "follow_up") {
      return buildContextualFollowUpFallback(
        classified.questionText,
        recentTurns,
        analysis,
        health,
        architecture,
      );
    }
    if (classified.decisionType) {
      return buildDeterministicRecommendation(
        classified.decisionType,
        analysis,
        health,
        architecture,
      );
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
        responseSource: "instant",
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
        responseSource: "instant",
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
        responseSource: "report",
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
          responseSource: "cache",
          originalSource: cached.originalSource,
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
      attachedIssue: activeIssueDetail,
      issueComments: activeIssueComments,
      issueCandidates: discoveredIssues,
      issueScopeNote: discoveryScopeNote,
      sourceContext: activeSourceContext,
    });

  const maxTokens = resolveOutputTokenBudget(classified.intent, classified.solverIntent);

  // Tier 3: External Server-Side AI Provider (/api/assistant)
  let externalRateLimited = false;
  let externalFallbackReason: string | undefined;
  let externalProviderName: string | undefined;
  let externalProviderModel: string | undefined;
  let externalStatus: number | undefined;
  if (!disableExternalProvider) {
    onStatus?.(
      classified.solverIntent === "generate_fix"
        ? "Preparing a proposed fix..."
        : classified.solverIntent === "generate_tests"
          ? "Generating regression tests..."
          : "Analyzing repository...",
    );
    let firstExternalTokenMs = 0;
    try {
      const extResult = await streamFromExternalApi({
        repository: analysis.repository.full_name,
        question: classified.questionText,
        reportContext: contextJson,
        maxTokens,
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
            responseSource: "gemini",
            providerName: extResult.providerName,
            providerModel: extResult.providerModel,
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
        const truncated = hasUnclosedCodeFence(finalText);
        if (cacheKey && !truncated) assistantResponseCache.set(cacheKey, finalText, "model", "gemini");
        return {
          text: finalText,
          aborted: false,
          truncated,
          recommendedIssues:
            discoveredIssues.length > 0
              ? alignRecommendedOrder(finalText, discoveredIssues)
              : undefined,
          verdict:
            classified.intent === "decision_recommendation"
              ? extractVerdictBadge(finalText)
              : undefined,
          metrics: makeMetrics({
            path: "external-stream",
            responseSource: "gemini",
            providerName: extResult.providerName ?? "gemini",
            providerModel: extResult.providerModel,
            providerStatus: extResult.status,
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
            responseSource: "gemini",
            providerName: extResult.providerName ?? "gemini",
            providerModel: extResult.providerModel,
            fallbackReason: "stream_interrupted",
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

      if (extResult.kind === "unavailable") {
        externalRateLimited = Boolean(extResult.rateLimited);
        externalFallbackReason = extResult.reason;
        externalProviderName = extResult.providerName;
        externalProviderModel = extResult.providerModel;
        externalStatus = extResult.status;
      }
    } catch {
      if (signal.aborted) {
        return {
          text: "",
          aborted: true,
          errorKind: "aborted",
          metrics: makeMetrics({
            path: "external-stream",
            responseSource: "gemini",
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
      externalFallbackReason = "external_exception";
    }
  } else {
    externalFallbackReason = "external_disabled";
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
        responseSource: "fallback",
        fallbackReason: "aborted",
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
    // Tier 5: Intelligent deterministic offline fallback (never permanently cached so Gemini recovery works)
    const fallbackText = buildOfflineFallback();
    return {
      text: fallbackText,
      aborted: false,
      recommendedIssues: discoveredIssues.length > 0 ? discoveredIssues : undefined,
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
        responseSource: "fallback",
        providerName: externalProviderName,
        providerModel: externalProviderModel,
        providerStatus: externalStatus,
        fallbackReason: externalFallbackReason ?? `browser_model_${availability.state}`,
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
          responseSource: "fallback",
          fallbackReason: "aborted",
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
          responseSource: "fallback",
          fallbackReason: "browser_model_timeout",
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
        assistantResponseCache.set(cacheKey, finalText, "model", "browser-model");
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
          responseSource: "browser-model",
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
          responseSource: "fallback",
          fallbackReason: "aborted",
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
          responseSource: "browser-model",
          fallbackReason: "stream_interrupted",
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
      responseSource: "fallback",
      providerName: externalProviderName,
      providerModel: externalProviderModel,
      providerStatus: externalStatus,
      fallbackReason: externalFallbackReason ?? "browser_model_failed",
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
