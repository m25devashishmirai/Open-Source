export type ExternalProviderId = "gemini";

export type ExternalProviderErrorKind =
  | "missing_key"
  | "invalid_key"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "upstream";

export class ExternalProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly kind: ExternalProviderErrorKind,
    public readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "ExternalProviderError";
  }
}

export interface StreamCompletionParams {
  systemPrompt: string;
  userPrompt: string;
  signal: AbortSignal;
  maxTokens?: number;
  temperature?: number;
}

export interface StreamCompletionResult {
  stream: ReadableStream<string>;
  model: string;
  retries: number;
  failovers: number;
}

export interface ExternalAIProvider {
  readonly id: ExternalProviderId;
  readonly model: string;
  readonly fallbackModel?: string;
  isConfigured(): boolean;
  streamCompletion(params: StreamCompletionParams): Promise<StreamCompletionResult>;
}
