#!/usr/bin/env node
/**
 * Entry point. One process serves the whole app:
 *  - API at /api (and webhooks later)
 *  - SPA at every non-API path
 *  - In development, Vite runs as middleware inside this same process
 *    (npm run dev starts everything on one command).
 *  - In production, npm run build then npm start serves client/dist.
 */

import { createServer as createViteServer } from 'vite';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, AppDeps } from './app.js';
import { loadConfig, ConfigError } from './config.js';
import { createProviders } from './providers/registry.js';
import { previewPage } from './preview/previewPage.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const clientDist = () => join(__dirname, '..', '..', 'client', 'dist');
const clientRoot = () => join(__dirname, '..', '..', 'client');

// Load .env from the repo root if present (development convenience).
try {
  // Node 20.12+ built-in .env loader.
  (process as any).loadEnvFile?.(join(__dirname, '..', '..', '.env'));
} catch {
  /* missing .env is fine; config defaults apply */
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
};

function mimeFor(path: string): string {
  return MIME[extname(path)] || 'application/octet-stream';
}

/** Minimal node req/res -> fetch Request adapter (body as stream). */
function toFetchRequest(req: http.IncomingMessage, baseUrl: string): Request {
  const url = new URL(req.url || '/', baseUrl);
  const headers = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
  }
  const hasBody = !['GET', 'HEAD'].includes(req.method || '');
  return new Request(url.toString(), {
    method: req.method,
    headers,
    body: hasBody ? (req as unknown as ReadableStream<Uint8Array>) : undefined,
    ...(hasBody ? { duplex: 'half' as const } : {}),
  });
}

function writeResponse(res: http.ServerResponse, response: Response): void {
  res.statusCode = response.status;
  const headers: Record<string, string> = {};
  response.headers.forEach((v, k) => {
    if (typeof v === 'string') headers[k] = v;
  });
  res.writeHead(res.statusCode, headers);
  if (response.body) {
    const reader = response.body.getReader();
    const pump = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) {
        res.end();
        return;
      }
      res.write(Buffer.from(value));
      return pump();
    };
    pump().catch(() => res.end());
  } else {
    res.end();
  }
}

/** Production static file server with SPA fallback to index.html. */
function prodServer(root: string) {
  const serveFile = (pathname: string): Response => {
    let file = pathname === '/' ? '/index.html' : pathname;
    if (file.startsWith('/preview')) file = '/preview.html';
    let abs = join(root, file);
    if (existsSync(abs) && !abs.endsWith('/')) {
      const body = readFileSync(abs);
      return new Response(body, { status: 200, headers: { 'content-type': mimeFor(abs) } });
    }
    if (!pathname.includes('.')) {
      const idx = join(root, 'index.html');
      if (existsSync(idx)) {
        return new Response(readFileSync(idx), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    }
    return new Response('Not found', { status: 404 });
  };
  return serveFile;
}

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error('\nEnvironment configuration error:\n');
      for (const m of e.missing) console.error(`  - ${m}`);
      console.error('\nSee .env.example for details.\n');
      process.exit(1);
    }
    throw e;
  }

  const providers = createProviders(config);
  providers.runtime.startReaper();
  const deps: AppDeps = { config, db: providers.db, providers };
  const app = createApp(deps, async (req) => {
    // Non-API request handled by frontend below; this path only triggers for
    // unknown /api which createApp already 404s. Kept for safety.
    return new Response('Not found', { status: 404 });
  });

  let vite: Awaited<ReturnType<typeof createViteServer>> | undefined;
  const serveFile =
    config.nodeEnv === 'development' ? null : prodServer(clientDist());

  if (config.nodeEnv === 'development') {
    vite = await createViteServer({
      root: clientRoot(),
      server: { middlewareMode: true },
      appType: 'spa',
    });
  } else if (!existsSync(join(clientDist(), 'index.html'))) {
    console.error(
      'client/dist is missing. Run `npm run build` first (builds client, then server).',
    );
    process.exit(1);
  }

  const server = http.createServer(async (req, res) => {
    const url = req.url || '/';
    const isApi = url === '/api' || url.startsWith('/api/') || url === '/mcp' || url.startsWith('/mcp/') || url.startsWith('/app/');
    try {
      if (isApi) {
        const fetchReq = toFetchRequest(req, config.appUrl);
        const response = await app.fetch(fetchReq);
        writeResponse(res, response);
      } else if (vite) {
        // Vite middleware handles the SPA + asset serving (dev only).
        vite.middlewares(req as never, res as never, (err?: unknown) => {
          if (err) {
            res.statusCode = 500;
            res.end('Vite middleware error: ' + String(err));
          } else {
            res.statusCode = 404;
            res.end('Not found');
          }
        });
      } else {
        const pathname = url.split('?')[0];
        const host = (req.headers.host || '').toLowerCase();
        const previewHost = new URL(config.previewOrigin).host;
        if (pathname.startsWith('/preview') || host === previewHost) {
          writeResponse(res, servePreview(config));
          return;
        }
        const response = serveFile!(pathname);
        writeResponse(res, response);
      }
    } catch (e) {
      res.statusCode = 500;
      res.end('Internal error');
      console.error(e);
    }
  });

  server.listen(config.port, () => {
    console.log(`\n  ${config.appName} running`);
    console.log(`  → ${config.appUrl}`);
    console.log(`  Preview origin: ${config.previewOrigin}\n`);
  });

  // Preview: a second origin served by the same process. No Ship It cookies
  // or tokens; in Phase 2 it hosts the sandboxed iframe + worker.
  if (config.nodeEnv === 'development') {
    const url = new URL(config.previewOrigin);
    const previewServer = http.createServer((_req, res) => {
      writeResponse(res, servePreview(config));
    });
    previewServer.listen(Number(url.port) || 3001, () => {
      console.log(`  Preview origin serving at ${config.previewOrigin} (same process)`);
    });
  }

  const shutdown = async () => {
    vite?.close().catch(() => {});
    await providers.runtime.close().catch(() => {});
    await providers.db.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

function servePreview(config: import('./config.js').Config): Response {
  return new Response(previewPage(config.appUrl, config.previewOrigin), {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    },
  });
}
