import { createReadStream, existsSync, statSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const require = createRequire(import.meta.url);
// The package's main entry is dist/prod/index.js; its fonts sit next to it.
const excalidrawFonts = path.join(path.dirname(require.resolve('@excalidraw/excalidraw')), 'fonts');

/**
 * Serve Excalidraw's fonts from our own origin instead of a public CDN
 * (works offline and keeps requests private). Dev: served from node_modules.
 * Build: copied to dist/fonts. See `window.EXCALIDRAW_ASSET_PATH` in main.tsx.
 */
function excalidrawFontsPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'sketchmind:excalidraw-fonts',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use('/fonts', (req, res, next) => {
        const file = path.join(
          excalidrawFonts,
          decodeURIComponent((req.url ?? '').split('?')[0] ?? ''),
        );
        if (!file.startsWith(excalidrawFonts) || !existsSync(file) || !statSync(file).isFile())
          return next();
        res.setHeader('content-type', 'font/woff2');
        res.setHeader('cache-control', 'public, max-age=31536000, immutable');
        createReadStream(file).pipe(res);
      });
    },
    async closeBundle() {
      await cp(excalidrawFonts, path.join(outDir, 'fonts'), { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), excalidrawFontsPlugin()],
  define: {
    // Required by @excalidraw/excalidraw when bundling with Vite (see its README).
    'process.env.IS_PREACT': JSON.stringify('false'),
  },
  build: {
    // Excalidraw (with its Mermaid support) is large by itself; that's expected.
    chunkSizeWarningLimit: 2500,
  },
  server: {
    port: 5173,
    proxy: {
      // In development the API runs on :8787; the browser only talks to Vite.
      '/api': 'http://localhost:8787',
    },
  },
});
