import {
  createGeminiProvider,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_MODEL,
} from "./gemini";
import type { ExternalAIProvider } from "./types";

export function getExternalAIProvider(): ExternalAIProvider | null {
  const providerId = (process.env.PULSE_AI_PROVIDER || "gemini").trim().toLowerCase();
  const model = process.env.PULSE_AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const fallbackModel =
    process.env.PULSE_AI_FALLBACK_MODEL?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;

  if (providerId === "gemini") {
    const provider = createGeminiProvider(model, fallbackModel);
    return provider.isConfigured() ? provider : null;
  }

  return null;
}

export function getExternalAIConfigSummary(): {
  provider: string;
  model: string;
  fallbackModel: string;
  configured: boolean;
} {
  const provider = (process.env.PULSE_AI_PROVIDER || "gemini").trim().toLowerCase();
  const model = process.env.PULSE_AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const fallbackModel =
    process.env.PULSE_AI_FALLBACK_MODEL?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;
  return {
    provider,
    model,
    fallbackModel,
    configured: provider === "gemini" && Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}
