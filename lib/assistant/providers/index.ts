import { createGeminiProvider, DEFAULT_GEMINI_MODEL } from "./gemini";
import type { ExternalAIProvider } from "./types";

export function getExternalAIProvider(): ExternalAIProvider | null {
  const providerId = (process.env.PULSE_AI_PROVIDER || "gemini").trim().toLowerCase();
  const model = process.env.PULSE_AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  if (providerId === "gemini") {
    const provider = createGeminiProvider(model);
    return provider.isConfigured() ? provider : null;
  }

  return null;
}

export function getExternalAIConfigSummary(): {
  provider: string;
  model: string;
  configured: boolean;
} {
  const provider = (process.env.PULSE_AI_PROVIDER || "gemini").trim().toLowerCase();
  const model = process.env.PULSE_AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  return {
    provider,
    model,
    configured: provider === "gemini" && Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}
