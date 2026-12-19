/**
 * Entry point for serverless platforms that speak the Web `fetch` API
 * (Cloudflare Workers, Vercel Edge/Functions with the Hono preset, Deno, Bun).
 * Settings come from the platform's environment bindings.
 */
import { createApp } from './app';
import { kvBoardStore, type KVLike } from './boards';
import { loadConfig, type Env } from './config';
import { buildProviders } from './providers';

/** Text settings, plus the BOARDS KV namespace on Cloudflare. */
type WorkerEnv = Env & { BOARDS?: KVLike };

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: WorkerEnv = {}, ctx?: unknown) {
    if (!app) {
      const { BOARDS, ...vars } = env;
      const merged: Env = { ...(typeof process !== 'undefined' ? process.env : {}), ...vars };
      const config = loadConfig({ ...merged, TRUST_PROXY: merged.TRUST_PROXY ?? 'true' });
      app = createApp({
        config,
        providers: buildProviders(config),
        ...(BOARDS ? { boards: kvBoardStore(BOARDS) } : {}),
      });
    }
    return app.fetch(request, env, ctx as never);
  },
};
