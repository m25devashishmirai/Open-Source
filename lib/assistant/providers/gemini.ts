import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from "@google/genai";
import {
  ExternalProviderError,
  type ExternalAIProvider,
  type StreamCompletionParams,
  type StreamCompletionResult,
} from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.5-flash-lite";

const OVERALL_REQUEST_DEADLINE_MS = 25_000;
const BASE_RETRY_DELAY_MS = 250;
const MAX_RETRY_DELAY_MS = 1_500;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 30_000;
const MAX_CIRCUIT_ENTRIES = 20;

interface ModelCircuitState {
  consecutiveFailures: number;
  openUntil: number;
}

const modelCircuits = new Map<string, ModelCircuitState>();

export function resetGeminiCircuitBreakers(): void {
  modelCircuits.clear();
}

export function getGeminiCircuitState(model: string): ModelCircuitState | undefined {
  return modelCircuits.get(model);
}

function isCircuitOpen(model: string, now = Date.now()): boolean {
  const state = modelCircuits.get(model);
  if (!state) return false;
  if (state.openUntil > now) return true;
  // Cooldown elapsed: allow half-open probe
  return false;
}

function recordCircuitSuccess(model: string): void {
  modelCircuits.delete(model);
}

function recordCircuitFailure(model: string, now = Date.now()): void {
  const current = modelCircuits.get(model) ?? { consecutiveFailures: 0, openUntil: 0 };
  const nextFailures = current.consecutiveFailures + 1;
  const openUntil = nextFailures >= CIRCUIT_FAILURE_THRESHOLD ? now + CIRCUIT_COOLDOWN_MS : 0;

  if (modelCircuits.has(model)) {
    modelCircuits.delete(model);
  } else if (modelCircuits.size >= MAX_CIRCUIT_ENTRIES) {
    const oldest = modelCircuits.keys().next().value;
    if (oldest !== undefined) modelCircuits.delete(oldest);
  }

  modelCircuits.set(model, { consecutiveFailures: nextFailures, openUntil });
}

export function buildThinkingConfig(model: string): ThinkingConfig | undefined {
  if (/^gemini-2\./i.test(model)) {
    return {
      thinkingBudget: 0,
      includeThoughts: false,
    };
  }
  if (/^gemini-3/i.test(model)) {
    return {
      thinkingLevel: ThinkingLevel.MINIMAL,
      includeThoughts: false,
    };
  }
  return undefined;
}

function extractStatusCode(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const err = error as Record<string, unknown>;
  if (typeof err.status === "number") return err.status;
  if (typeof err.statusCode === "number") return err.statusCode;
  if (typeof err.code === "number") return err.code;
  return null;
}

function extractRetryAfterSec(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const err = error as Record<string, unknown>;
  const raw = err.retryAfter;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.ceil(raw);
  }
  return null;
}

function classifyGeminiError(error: unknown, timedOut: boolean): ExternalProviderError {
  if (error instanceof ExternalProviderError) return error;
  if (timedOut) {
    return new ExternalProviderError("Gemini request timed out.", 504, "timeout");
  }
  const message = error instanceof Error ? error.message : "Gemini request failed.";
  const status = extractStatusCode(error);
  const retryAfter = extractRetryAfterSec(error);

  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|invalid\s+api\s*key|permission_denied/i.test(message)
  ) {
    return new ExternalProviderError("Gemini API key was rejected.", 401, "invalid_key");
  }

  if (
    status === 429 ||
    /\b429\b|RESOURCE_EXHAUSTED|quota|rate\s*limit/i.test(message)
  ) {
    return new ExternalProviderError(
      "Gemini API quota or rate limit reached.",
      429,
      "rate_limited",
      retryAfter,
    );
  }

  if (
    status === 503 ||
    /\b503\b|Service Unavailable|UNAVAILABLE|overloaded/i.test(message)
  ) {
    return new ExternalProviderError(
      "Gemini service is temporarily unavailable.",
      503,
      "unavailable",
      retryAfter,
    );
  }

  if (
    status === 404 ||
    status === 400 ||
    /not\s+found|unsupported\s+model|invalid\s+argument/i.test(message)
  ) {
    return new ExternalProviderError(
      "Configured Gemini model or generation config is unavailable.",
      status ?? 400,
      "unavailable",
    );
  }

  return new ExternalProviderError("Gemini upstream service failed.", 502, "upstream");
}

function isTemporary503OrTransient(err: ExternalProviderError): boolean {
  return err.status === 503 || err.status === 502 || err.kind === "timeout";
}

function computeJitteredBackoffMs(attemptIndex: number, retryAfterSec: number | null): number {
  if (retryAfterSec !== null && retryAfterSec > 0) {
    return Math.min(retryAfterSec * 1000, MAX_RETRY_DELAY_MS);
  }
  const exp = BASE_RETRY_DELAY_MS * Math.pow(2, attemptIndex);
  const jitter = Math.floor(Math.random() * 150);
  return Math.min(exp + jitter, MAX_RETRY_DELAY_MS);
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal.aborted) return Promise.reject(new Error("ABORTED"));

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("ABORTED"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function createGeminiProvider(
  model = DEFAULT_GEMINI_MODEL,
  fallbackModel = DEFAULT_GEMINI_FALLBACK_MODEL,
): ExternalAIProvider {
  const getApiKey = () => process.env.GEMINI_API_KEY?.trim() || "";

  return {
    id: "gemini",
    model,
    fallbackModel,
    isConfigured() {
      return Boolean(getApiKey());
    },
    async streamCompletion({
      systemPrompt,
      userPrompt,
      signal,
      maxTokens = 1024,
      temperature = 0.3,
    }: StreamCompletionParams): Promise<StreamCompletionResult> {
      const apiKey = getApiKey();
      if (!apiKey) {
        throw new ExternalProviderError(
          "GEMINI_API_KEY is not configured.",
          503,
          "missing_key",
        );
      }

      if (signal.aborted) {
        throw new Error("ABORTED");
      }

      const deadlineAt = Date.now() + OVERALL_REQUEST_DEADLINE_MS;
      const ai = new GoogleGenAI({ apiKey });

      const attemptModel = async (
        targetModel: string,
      ): Promise<ReadableStream<string>> => {
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs <= 100) {
          throw new ExternalProviderError("Gemini request deadline exceeded.", 504, "timeout");
        }

        const attemptController = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          attemptController.abort();
        }, remainingMs);

        const onParentAbort = () => attemptController.abort();
        signal.addEventListener("abort", onParentAbort, { once: true });

        const thinkingConfig = buildThinkingConfig(targetModel);
        let responseStream: AsyncIterable<{ text?: string }>;
        try {
          responseStream = await ai.models.generateContentStream({
            model: targetModel,
            contents: userPrompt,
            config: {
              systemInstruction: systemPrompt,
              maxOutputTokens: maxTokens,
              temperature,
              ...(thinkingConfig ? { thinkingConfig } : {}),
              abortSignal: attemptController.signal,
            },
          });
          recordCircuitSuccess(targetModel);
        } catch (error) {
          clearTimeout(timer);
          signal.removeEventListener("abort", onParentAbort);
          if (signal.aborted && !timedOut) {
            throw new Error("ABORTED");
          }
          const classified = classifyGeminiError(error, timedOut);
          if (isTemporary503OrTransient(classified)) {
            recordCircuitFailure(targetModel);
          }
          throw classified;
        }

        // Once generateContentStream resolves and streaming begins, never retry or fail over
        return new ReadableStream<string>({
          async start(controller) {
            try {
              for await (const chunk of responseStream) {
                if (signal.aborted) break;
                if (typeof chunk.text === "string" && chunk.text.length > 0) {
                  controller.enqueue(chunk.text);
                }
              }
              controller.close();
            } catch (error) {
              if (signal.aborted && !timedOut) {
                controller.close();
                return;
              }
              controller.error(classifyGeminiError(error, timedOut));
            } finally {
              clearTimeout(timer);
              signal.removeEventListener("abort", onParentAbort);
            }
          },
          cancel() {
            clearTimeout(timer);
            signal.removeEventListener("abort", onParentAbort);
            attemptController.abort();
          },
        });
      };

      let retries = 0;
      let failovers = 0;
      let lastError: ExternalProviderError | null = null;

      // 1. Primary model (with at most 1 retry on temporary 503/transient error)
      if (!isCircuitOpen(model)) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const stream = await attemptModel(model);
            return { stream, model, retries, failovers };
          } catch (error) {
            if (error instanceof Error && error.message === "ABORTED") throw error;
            const classified =
              error instanceof ExternalProviderError
                ? error
                : classifyGeminiError(error, false);
            lastError = classified;

            // Never retry authentication, invalid config, or rate-limit errors
            if (
              classified.kind === "invalid_key" ||
              classified.kind === "rate_limited" ||
              classified.status === 400 ||
              classified.status === 404
            ) {
              if (classified.kind === "invalid_key" || classified.kind === "rate_limited") {
                throw classified;
              }
              break;
            }

            if (attempt === 0 && isTemporary503OrTransient(classified)) {
              const backoffMs = computeJitteredBackoffMs(attempt, classified.retryAfter);
              const remainingMs = deadlineAt - Date.now();
              if (remainingMs > backoffMs + 300) {
                retries += 1;
                await sleepWithAbort(backoffMs, signal);
                continue;
              }
            }
            break;
          }
        }
      }

      // 2. Secondary Flash-Lite failover within remaining request deadline
      if (fallbackModel && fallbackModel !== model && !isCircuitOpen(fallbackModel)) {
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs > 300) {
          failovers += 1;
          try {
            const stream = await attemptModel(fallbackModel);
            return { stream, model: fallbackModel, retries, failovers };
          } catch (error) {
            if (error instanceof Error && error.message === "ABORTED") throw error;
            lastError =
              error instanceof ExternalProviderError
                ? error
                : classifyGeminiError(error, false);
          }
        }
      }

      throw (
        lastError ??
        new ExternalProviderError(
          "Gemini models are temporarily unavailable.",
          503,
          "unavailable",
        )
      );
    },
  };
}
