export type ModelAvailabilityState =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable"
  | "unsupported";

export interface ModelSession {
  prompt: (text: string, options?: { signal?: AbortSignal }) => Promise<string>;
  promptStreaming?: (
    text: string,
    options?: { signal?: AbortSignal },
  ) => AsyncIterable<string | Uint8Array>;
  destroy: () => void;
}

export interface LocalLanguageModel {
  availability: () => Promise<string>;
  create: (options?: { signal?: AbortSignal }) => Promise<ModelSession>;
}

const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;

export class AssistantModelManager {
  private session: ModelSession | null = null;
  private sessionRepoKey: string | null = null;
  private initPromise: Promise<ModelSession | null> | null = null;
  private cachedAvailability: ModelAvailabilityState | null = null;
  private inactivityTimer: ReturnType<typeof setTimeout> | null = null;

  private getApi(): LocalLanguageModel | undefined {
    return (globalThis as typeof globalThis & { LanguageModel?: LocalLanguageModel }).LanguageModel;
  }

  async checkAvailability(force = false): Promise<{
    state: ModelAvailabilityState;
    durationMs: number;
  }> {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    const api = this.getApi();
    if (!api) {
      this.cachedAvailability = "unsupported";
      return {
        state: "unsupported",
        durationMs: Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - start),
      };
    }
    if (!force && this.cachedAvailability === "available") {
      return { state: "available", durationMs: 0 };
    }
    try {
      const raw = await api.availability();
      const state: ModelAvailabilityState =
        raw === "available" || raw === "readily"
          ? "available"
          : raw === "downloadable" || raw === "after-download"
            ? "downloadable"
            : raw === "downloading"
              ? "downloading"
              : "unavailable";
      this.cachedAvailability = state;
      return {
        state,
        durationMs: Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - start),
      };
    } catch {
      this.cachedAvailability = "unavailable";
      return {
        state: "unavailable",
        durationMs: Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - start),
      };
    }
  }

  private resetInactivityTimer() {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    if (typeof setTimeout !== "undefined") {
      this.inactivityTimer = setTimeout(() => {
        this.releaseSession();
      }, INACTIVITY_TIMEOUT_MS);
    }
  }

  async getOrCreateSession(
    repoKey: string,
    signal?: AbortSignal,
  ): Promise<{ session: ModelSession | null; initMs: number; reused: boolean }> {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    const api = this.getApi();
    if (!api) return { session: null, initMs: 0, reused: false };

    // Release previous repository session to prevent cross-repository context leaks
    if (this.session && this.sessionRepoKey !== repoKey) {
      this.releaseSession();
    }

    if (this.session && this.sessionRepoKey === repoKey) {
      this.resetInactivityTimer();
      return { session: this.session, initMs: 0, reused: true };
    }

    if (!this.initPromise) {
      this.initPromise = api
        .create({ signal })
        .then((created) => {
          if (signal?.aborted) {
            created.destroy();
            return null;
          }
          this.session = created;
          this.sessionRepoKey = repoKey;
          this.resetInactivityTimer();
          return created;
        })
        .catch(() => null)
        .finally(() => {
          this.initPromise = null;
        });
    }

    const session = await this.initPromise;
    return {
      session,
      initMs: Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - start),
      reused: false,
    };
  }

  async generate(params: {
    repoKey: string;
    prompt: string;
    signal: AbortSignal;
    onChunk?: (accumulated: string) => void;
  }): Promise<{
    text: string;
    streamed: boolean;
    sessionInitMs: number;
    reusedSession: boolean;
    timeToFirstTokenMs: number;
  }> {
    const genStart = typeof performance !== "undefined" ? performance.now() : Date.now();
    const { session, initMs, reused } = await this.getOrCreateSession(params.repoKey, params.signal);
    if (!session) {
      throw new Error("MODEL_UNAVAILABLE");
    }

    const runWithSession = async (activeSession: ModelSession) => {
      if (typeof activeSession.promptStreaming === "function") {
        let accumulated = "";
        let firstTokenMs = 0;
        const decoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
        const stream = activeSession.promptStreaming(params.prompt, { signal: params.signal });
        for await (const rawChunk of stream) {
          if (params.signal.aborted) break;
          const chunk =
            typeof rawChunk === "string"
              ? rawChunk
              : decoder
                ? decoder.decode(rawChunk, { stream: true })
                : String(rawChunk);
          if (!chunk) continue;
          if (!firstTokenMs) {
            firstTokenMs = Math.max(
              0,
              (typeof performance !== "undefined" ? performance.now() : Date.now()) - genStart,
            );
          }
          // Handle both delta chunks and cumulative snapshots safely
          if (accumulated && chunk.startsWith(accumulated)) {
            accumulated = chunk;
          } else {
            accumulated += chunk;
          }
          params.onChunk?.(accumulated);
        }
        if (decoder) {
          const tail = decoder.decode();
          if (tail) {
            accumulated += tail;
            params.onChunk?.(accumulated);
          }
        }
        return {
          text: accumulated,
          streamed: true,
          timeToFirstTokenMs:
            firstTokenMs ||
            Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - genStart),
        };
      }

      const full = await activeSession.prompt(params.prompt, { signal: params.signal });
      const ttft = Math.max(
        0,
        (typeof performance !== "undefined" ? performance.now() : Date.now()) - genStart,
      );
      params.onChunk?.(full);
      return { text: full, streamed: false, timeToFirstTokenMs: ttft };
    };

    try {
      const result = await runWithSession(session);
      this.resetInactivityTimer();
      return {
        ...result,
        sessionInitMs: initMs,
        reusedSession: reused,
      };
    } catch (err) {
      if (params.signal.aborted) throw err;
      // Context exhaustion or stale session: release and retry once with a fresh session
      this.releaseSession();
      const retry = await this.getOrCreateSession(params.repoKey, params.signal);
      if (!retry.session) throw err;
      const result = await runWithSession(retry.session);
      this.resetInactivityTimer();
      return {
        ...result,
        sessionInitMs: initMs + retry.initMs,
        reusedSession: false,
      };
    }
  }

  releaseSession(): void {
    if (this.inactivityTimer) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
    try {
      this.session?.destroy();
    } catch {
      // Ignore destroy errors
    }
    this.session = null;
    this.sessionRepoKey = null;
  }

  resetForTests(): void {
    this.releaseSession();
    this.initPromise = null;
    this.cachedAvailability = null;
  }
}

export const assistantModelManager = new AssistantModelManager();
