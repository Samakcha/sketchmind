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
    if (name === 'gemini') {
      out.push(new GeminiProvider({ apiKey: s.apiKey, model: s.model, baseUrl: s.baseUrl }));
    } else {
      out.push(
        new OpenAICompatibleProvider({
          name,
          apiKey: s.apiKey,
          model: s.model,
          baseUrl: s.baseUrl,
          supportsImages: false,
          // Ollama's OpenAI endpoint supports json_object; so do Groq and OpenRouter.
          supportsJsonMode: true,
          ...(name === 'openrouter' ? { headers: { 'X-Title': APP_NAME } } : {}),
        }),
      );
    }
  }
  return out;
}
