import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// App entry for the client. In development the server imports Vite's
// middlewares directly; in production this builds client/dist.
export default defineConfig({
  plugins: [react()],
  // Preview origin is served by the same backend process in production.
  build: { outDir: 'dist', sourcemap: true },
  server: { port: 3000 },
});