import { createGroqProvider, DEFAULT_GROQ_MODEL } from "./groq";
import type { ExternalAIProvider } from "./types";

export function getExternalAIProvider(): ExternalAIProvider | null {
  const providerId = (process.env.PULSE_AI_PROVIDER || "groq").trim().toLowerCase();
  const model = process.env.PULSE_AI_MODEL?.trim() || DEFAULT_GROQ_MODEL;

  if (providerId === "groq") {
    const provider = createGroqProvider(model);
    return provider.isConfigured() ? provider : null;
  }

  return null;
}

export function getExternalAIConfigSummary(): {
  provider: string;
  model: string;
  configured: boolean;
} {
  const provider = (process.env.PULSE_AI_PROVIDER || "groq").trim().toLowerCase();
  const model = process.env.PULSE_AI_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  return {
    provider,
    model,
    configured: Boolean(process.env.GROQ_API_KEY?.trim()),
  };
}
