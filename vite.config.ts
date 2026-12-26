import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [preact()],
  cacheDir: '.cache/vite',
  build: {
    target: 'es2022',
    // MapLibre is one big file by nature. It loads after the page is already usable.
    chunkSizeWarningLimit: 1200,
  },
  server: { strictPort: true },
  preview: { strictPort: true },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
} as Parameters<typeof defineConfig>[0]);
