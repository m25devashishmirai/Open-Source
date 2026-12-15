import {
  ExternalProviderError,
  type ExternalAIProvider,
  type StreamCompletionParams,
} from "./types";

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const PROVIDER_TIMEOUT_MS = 18_000;

export function createGroqProvider(modelOverride?: string): ExternalAIProvider {
  const model = modelOverride?.trim() || DEFAULT_GROQ_MODEL;

  return {
    id: "groq",
    model,

    isConfigured(): boolean {
      return Boolean(process.env.GROQ_API_KEY?.trim());
    },

    async streamCompletion({
      systemPrompt,
      userPrompt,
      signal,
      maxTokens = 480,
      temperature = 0.3,
    }: StreamCompletionParams): Promise<ReadableStream<string>> {
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) {
        throw new ExternalProviderError("External AI provider is not configured.", 503, "missing_key");
      }

      const combinedSignal = AbortSignal.any([signal, AbortSignal.timeout(PROVIDER_TIMEOUT_MS)]);

      let response: Response;
      try {
        response = await fetch(GROQ_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            stream: true,
            max_tokens: maxTokens,
            temperature,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
          signal: combinedSignal,
        });
      } catch (err) {
        const isTimeout =
          err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        throw new ExternalProviderError(
          isTimeout ? "External AI request timed out." : "External AI request failed.",
          isTimeout ? 504 : 502,
          isTimeout ? "timeout" : "upstream",
        );
      }

      if (!response.ok) {
        const retryHeader = Number(response.headers.get("retry-after"));
        const retryAfter = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : null;
        if (response.status === 429) {
          throw new ExternalProviderError(
            "External AI rate limit reached.",
            429,
            "rate_limited",
            retryAfter,
          );
        }
        throw new ExternalProviderError(
          "External AI service is temporarily unavailable.",
          response.status >= 500 ? 503 : 502,
          "upstream",
          retryAfter,
        );
      }

      if (!response.body) {
        throw new ExternalProviderError("External AI returned an empty stream.", 502, "upstream");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      return new ReadableStream<string>({
        async pull(controller) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                const tail = decoder.decode();
                if (tail) buffer += tail;
                for (const line of buffer.split("\n")) {
                  const trimmed = line.trim();
                  if (!trimmed.startsWith("data:")) continue;
                  const payload = trimmed.slice(5).trim();
                  if (!payload || payload === "[DONE]") continue;
                  try {
                    const parsed = JSON.parse(payload) as {
                      choices?: { delta?: { content?: string } }[];
                    };
                    const delta = parsed.choices?.[0]?.delta?.content;
                    if (delta) controller.enqueue(delta);
                  } catch {
                    // Ignore malformed partial SSE frames at EOF
                  }
                }
                controller.close();
                return;
              }

              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";

              let emitted = false;
              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const payload = trimmed.slice(5).trim();
                if (!payload) continue;
                if (payload === "[DONE]") {
                  controller.close();
                  return;
                }
                try {
                  const parsed = JSON.parse(payload) as {
                    choices?: { delta?: { content?: string } }[];
                  };
                  const delta = parsed.choices?.[0]?.delta?.content;
                  if (delta) {
                    controller.enqueue(delta);
                    emitted = true;
                  }
                } catch {
                  // Skip non-JSON SSE comments/frames
                }
              }
              if (emitted) return;
            }
          } catch (err) {
            if (signal.aborted) {
              controller.close();
            } else {
              controller.error(err);
            }
          }
        },
        cancel() {
          void reader.cancel();
        },
      });
    },
  };
}
