/**
 * Entry point for serverless platforms that speak the Web `fetch` API
 * (Cloudflare Workers, Vercel Edge/Functions with the Hono preset, Deno, Bun).
 * Settings come from the platform's environment bindings.
 */
import { createApp } from './app';
import { loadConfig, type Env } from './config';
import { buildProviders } from './providers';

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: Env = {}, ctx?: unknown) {
    if (!app) {
      const merged: Env = { ...(typeof process !== 'undefined' ? process.env : {}), ...env };
      const config = loadConfig({ ...merged, TRUST_PROXY: merged.TRUST_PROXY ?? 'true' });
      app = createApp({ config, providers: buildProviders(config) });
    }
    return app.fetch(request, env, ctx as never);
  },
};
