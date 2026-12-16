import { OpenAICompatibleProvider } from './openaiCompatible';

/**
 * Gemini through Google's OpenAI-compatible endpoint
 * (https://ai.google.dev/gemini-api/docs/openai). Supports images.
 * JSON mode is left off: we ask for JSON in the prompt and validate it,
 * which works across all Gemini models.
 */
export class GeminiProvider extends OpenAICompatibleProvider {
  constructor(opts: {
    apiKey: string;
    model: string;
    baseUrl: string;
    reasoningEffort?: string;
    fetchImpl?: typeof fetch;
  }) {
    super({ ...opts, name: 'gemini', supportsImages: true, supportsJsonMode: false });
  }
}
