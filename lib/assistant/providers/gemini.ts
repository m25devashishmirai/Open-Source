import { GoogleGenAI } from "@google/genai";
import {
  ExternalProviderError,
  type ExternalAIProvider,
  type StreamCompletionParams,
} from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const GEMINI_TIMEOUT_MS = 15_000;

function extractStatusCode(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const err = error as Record<string, unknown>;
  if (typeof err.status === "number") return err.status;
  if (typeof err.statusCode === "number") return err.statusCode;
  if (typeof err.code === "number") return err.code;
  return null;
}

function classifyGeminiError(error: unknown, timedOut: boolean): ExternalProviderError {
  if (error instanceof ExternalProviderError) return error;
  if (timedOut) {
    return new ExternalProviderError("Gemini request timed out.", 504, "timeout");
  }
  const message =
    error instanceof Error ? error.message : "Gemini request failed.";
  const status = extractStatusCode(error);

  if (
    status === 429 ||
    /\b429\b|RESOURCE_EXHAUSTED|quota|rate\s*limit/i.test(message)
  ) {
    return new ExternalProviderError(
      "Gemini API quota or rate limit reached.",
      429,
      "rate_limited",
    );
  }

  if (
    status === 404 ||
    /not\s+found|unsupported\s+model|model.*unavailable/i.test(message)
  ) {
    return new ExternalProviderError(
      "Configured Gemini model is unavailable.",
      503,
      "unavailable",
    );
  }

  return new ExternalProviderError(
    "Gemini upstream service failed.",
    502,
    "upstream",
  );
}

export function createGeminiProvider(
  model = DEFAULT_GEMINI_MODEL,
): ExternalAIProvider {
  const getApiKey = () => process.env.GEMINI_API_KEY?.trim() || "";

  return {
    id: "gemini",
    model,
    isConfigured() {
      return Boolean(getApiKey());
    },
    async streamCompletion({
      systemPrompt,
      userPrompt,
      signal,
      maxTokens = 512,
      temperature = 0.3,
    }: StreamCompletionParams) {
      const apiKey = getApiKey();
      if (!apiKey) {
        throw new ExternalProviderError(
          "GEMINI_API_KEY is not configured.",
          503,
          "missing_key",
        );
      }

      const timeoutController = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        timeoutController.abort();
      }, GEMINI_TIMEOUT_MS);

      const onParentAbort = () => timeoutController.abort();
      if (signal.aborted) {
        clearTimeout(timer);
        throw new Error("ABORTED");
      }
      signal.addEventListener("abort", onParentAbort, { once: true });

      const ai = new GoogleGenAI({ apiKey });

      let responseStream: AsyncIterable<{ text?: string }>;
      try {
        responseStream = await ai.models.generateContentStream({
          model,
          contents: userPrompt,
          config: {
            systemInstruction: systemPrompt,
            maxOutputTokens: maxTokens,
            temperature,
            thinkingConfig: {
              thinkingBudget: 0,
            },
            abortSignal: timeoutController.signal,
          },
        });
      } catch (error) {
        clearTimeout(timer);
        signal.removeEventListener("abort", onParentAbort);
        if (signal.aborted && !timedOut) {
          throw new Error("ABORTED");
        }
        throw classifyGeminiError(error, timedOut);
      }

      return new ReadableStream<string>({
        async start(controller) {
          try {
            for await (const chunk of responseStream) {
              if (signal.aborted) {
                break;
              }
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
          timeoutController.abort();
        },
      });
    },
  };
}
