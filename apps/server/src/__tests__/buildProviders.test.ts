import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { buildProviders } from '../providers';

describe('buildProviders', () => {
  it('adds a backup for each extra model in a comma-separated list', () => {
    const providers = buildProviders(
      loadConfig({
        GEMINI_API_KEY: 'k',
        GEMINI_MODEL: 'big-model, lite-model',
        GROQ_API_KEY: 'k',
        GROQ_MODEL: 'g',
      }),
      () => {},
    );
    expect(providers.map((p) => `${p.name}:${p.model}`)).toEqual([
      'gemini:big-model',
      'gemini:lite-model',
      'groq:g',
    ]);
  });
});
