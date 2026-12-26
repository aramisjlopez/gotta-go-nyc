import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as { version: string };

/** The reports API while you work on the app. It keeps everything in memory, so a restart forgets it. */
function localApi(): Plugin {
  return {
    name: 'local-api',
    apply: 'serve',
    async configureServer(server) {
      const { answer } = await import('./scripts/site/api.ts');
      server.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith(`${server.config.base}api/`)) return next();
        answer(request, response, server.config.base).catch(next);
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  // A copy that lives in a folder: BASE_PATH=/gotta-go-nyc/ npm run build
  base: process.env.BASE_PATH ?? '/',
  plugins: [preact(), mode !== 'test' && localApi()],
  cacheDir: '.cache/vite',
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
  build: {
    target: 'es2022',
    // MapLibre is one big file by nature. It loads after the page is already usable.
    chunkSizeWarningLimit: 1200,
    // Small files stay files: the security headers don't allow fonts or scripts written into the page.
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        // The map library changes a few times a year and our map code every week. Apart, a release costs people who come
        // back 20 KB instead of 300.
        codeSplitting: { groups: [{ name: 'maplibre', test: /node_modules[\\/]maplibre-gl[\\/]/ }] },
      },
    },
  },
  server: { strictPort: true },
  preview: { strictPort: true },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
}));
