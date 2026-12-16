export interface Message {
  role: 'user' | 'assistant';
  content: string;
}

export interface GenerateRequest {
  system: string;
  messages: Message[];
  /** Data URLs (data:image/png;base64,...). Only sent to providers that support images. */
  images?: string[];
  /** Ask for a JSON object reply. */
  jsonMode?: boolean;
  signal?: AbortSignal;
}

export interface AIProvider {
  name: string;
  model: string;
  supportsImages: boolean;
  generate(req: GenerateRequest): AsyncIterable<string>;
}

/** A provider failure. `retryable` means the next provider in the chain should be tried. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly status?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }

  get isRateLimit() {
    return this.status === 429;
  }
}
