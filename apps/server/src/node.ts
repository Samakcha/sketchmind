import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { createApp } from './app';
import { loadConfig } from './config';
import { buildProviders } from './providers';

// Load apps/server/.env when present (Node 22+ has this built in).
if (existsSync('.env')) process.loadEnvFile('.env');

// Board links from the MCP point at the Vite dev server unless PUBLIC_URL says otherwise.
const config = loadConfig({ PUBLIC_URL: 'http://localhost:5173', ...process.env });
const providers = buildProviders(config);
const app = createApp({
  config,
  providers,
  getIp: (c) => getConnInfo(c).remote.address,
});

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`[server] listening on http://localhost:${info.port}`);
  console.log(
    providers.length
      ? `[server] AI providers in order: ${providers.map((p) => `${p.name} (${p.model})`).join(' → ')}`
      : '[server] no AI providers configured yet; AI buttons will show a setup message',
  );
});
