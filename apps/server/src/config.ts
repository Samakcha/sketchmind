export type Env = Record<string, string | undefined>;

export interface ProviderSettings {
  name: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  /** reasoning_effort for thinking models (Gemini only for now). */
  reasoningEffort?: string;
}

export interface ServerConfig {
  port: number;
  corsOrigins: string[];
  providerOrder: string[];
  providers: Record<string, ProviderSettings>;
  timeoutMs: number;
  hedgeMs: number;
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
  maxNodes: number;
  maxChars: number;
  cacheTtlSeconds: number;
  trustProxy: boolean;
  /** Where the web app lives, for board links. Empty: the origin the request came to. */
  publicUrl: string;
  mcpRateLimitPerMinute: number;
  mcpRateLimitPerDay: number;
}

const int = (v: string | undefined, fallback: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const list = (v: string | undefined, fallback: string[]) =>
  v
    ? v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : fallback;

/** Read all server settings from environment variables. See `.env.example`. */
export function loadConfig(env: Env): ServerConfig {
  return {
    port: int(env.PORT, 8787),
    corsOrigins: list(env.CORS_ORIGIN, ['http://localhost:5173']),
    providerOrder: list(env.AI_PROVIDER_ORDER, ['gemini', 'groq', 'openrouter']).map((s) =>
      s.toLowerCase(),
    ),
    providers: {
      gemini: {
        name: 'gemini',
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL,
        baseUrl: env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta/openai',
        // "low" keeps Gemini's thinking short so answers start quickly. Set it empty to use the model default.
        reasoningEffort: env.GEMINI_REASONING_EFFORT ?? 'low',
      },
      groq: {
        name: 'groq',
        apiKey: env.GROQ_API_KEY,
        model: env.GROQ_MODEL,
        // gpt-oss models think first; "low" makes empty or cut-off replies much rarer.
        reasoningEffort: env.GROQ_REASONING_EFFORT ?? 'low',
        baseUrl: env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1',
      },
      openrouter: {
        name: 'openrouter',
        apiKey: env.OPENROUTER_API_KEY,
        model: env.OPENROUTER_MODEL,
        baseUrl: env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
      },
      ollama: {
        name: 'ollama',
        apiKey: 'ollama',
        model: env.OLLAMA_MODEL,
        baseUrl: env.OLLAMA_BASE_URL ?? 'http://localhost:11434/v1',
      },
    },
    timeoutMs: int(env.AI_TIMEOUT_MS, 45_000),
    hedgeMs: int(env.AI_HEDGE_MS, 5_000),
    rateLimitPerMinute: int(env.RATE_LIMIT_PER_MINUTE, 10),
    rateLimitPerDay: int(env.RATE_LIMIT_PER_DAY, 200),
    maxNodes: int(env.MAX_NODES, 300),
    maxChars: int(env.MAX_CHARS, 30_000),
    cacheTtlSeconds: int(env.CACHE_TTL_SECONDS, 600),
    trustProxy: env.TRUST_PROXY === 'true',
    publicUrl: (env.PUBLIC_URL ?? '').replace(/\/$/, ''),
    // Many people's assistants can share one IP, so these are higher than the app's.
    mcpRateLimitPerMinute: int(env.MCP_RATE_LIMIT_PER_MINUTE, 20),
    mcpRateLimitPerDay: int(env.MCP_RATE_LIMIT_PER_DAY, 300),
  };
}
