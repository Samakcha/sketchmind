import type { ServerConfig } from '../config';
import { GeminiProvider } from './gemini';
import { OpenAICompatibleProvider } from './openaiCompatible';
import type { AIProvider } from './types';
import { APP_NAME } from '@sketchmind/shared';

export * from './types';
export * from './chain';

/**
 * Build the provider chain from config, in AI_PROVIDER_ORDER. Providers with
 * no key or no model are skipped, with a warning listing what's missing.
 */
export function buildProviders(
  config: ServerConfig,
  log: (m: string) => void = console.warn,
): AIProvider[] {
  const out: AIProvider[] = [];
  for (const name of config.providerOrder) {
    const s = config.providers[name];
    if (!s) {
      log(`[ai] unknown provider "${name}" in AI_PROVIDER_ORDER, skipping`);
      continue;
    }
    const upper = name.toUpperCase();
    if (!s.apiKey || !s.model || !s.baseUrl) {
      const missing = [!s.apiKey && `${upper}_API_KEY`, !s.model && `${upper}_MODEL`].filter(
        Boolean,
      );
      log(`[ai] ${name} skipped: set ${missing.join(' and ')}`);
      continue;
    }
    // A comma-separated model list adds backups: "gemini-3.8-flash,gemini-3.5-flash-lite"
    // tries the second model when the first is busy or failing.
    const models = s.model
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    for (const model of models) {
      if (name === 'gemini') {
        out.push(
          new GeminiProvider({
            apiKey: s.apiKey,
            model,
            baseUrl: s.baseUrl,
            ...(s.reasoningEffort ? { reasoningEffort: s.reasoningEffort } : {}),
          }),
        );
      } else {
        out.push(
          new OpenAICompatibleProvider({
            name,
            apiKey: s.apiKey,
            model,
            baseUrl: s.baseUrl,
            supportsImages: false,
            // Groq's JSON mode rejects any reply it can't parse ("Failed to validate JSON")
            // instead of returning it, so for Groq we ask for JSON in the prompt and let
            // our own tolerant parser and retry handle it.
            supportsJsonMode: name !== 'groq',
            ...(s.reasoningEffort ? { reasoningEffort: s.reasoningEffort } : {}),
            ...(name === 'openrouter' ? { headers: { 'X-Title': APP_NAME } } : {}),
          }),
        );
      }
    }
  }
  return out;
}
