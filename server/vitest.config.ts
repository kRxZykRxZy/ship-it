import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { target: 'node22' },
  ssr: {
    external: ['node:sqlite'],
  },
  test: {
    environment: 'node',
    globals: false,
    server: {
      deps: {
        external: ['node:sqlite'],
        optimizer: {
          ssr: { enabled: false },
        },
      },
    },
  },
});