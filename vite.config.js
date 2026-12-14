import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url))

// Cross-origin isolation is required so the Mediabunny extension WASM can use
// shared-memory threads (SharedArrayBuffer). Without it the benchmarks are skewed.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

/**
 * Sets the isolation headers on EVERY response, including 304 Not Modified. Vite's `headers` option leaves them off
 * 304s, and WebKit then refuses the revalidated worker script ("blocked by Cross-Origin-Embedder-Policy"), so every
 * second worker job failed in Safari/WebKit. Chrome and Firefox keep the cached headers, so they never showed it.
 */
function isolationOnEveryResponse() {
  const handler = (_req, res, next) => {
    for (const [k, v] of Object.entries(isolationHeaders)) res.setHeader(k, v)
    next()
  }
  return {
    name: 'isolation-on-every-response',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  }
}

const BENCH_SERVER = process.env.BENCH_SERVER ?? 'http://127.0.0.1:5199'

/**
 * Same-origin bridge to the OPTIONAL bench-server (CPU/GPU sampler), so calls work under COEP.
 * Unlike Vite's proxy it stays silent when the server isn't running (answers 503), because the
 * editor polls it and must work fully without it.
 */
function benchApiBridge() {
  const handler = (req, res, next) => {
    if (!req.url?.startsWith('/bench-api/')) return next()
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', async () => {
      try {
        const r = await fetch(BENCH_SERVER + req.url.slice('/bench-api'.length), {
          method: req.method,
          // The browser's socket ports let the bench-server find WHICH browser process made this request (lsof).
          headers: { 'content-type': 'application/json', 'x-bench-peer-port': String(req.socket.remotePort ?? ''), 'x-bench-page-port': String(req.socket.localPort ?? '') },
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          // longer than the page's longest wait (session start: 15 s), so the page decides when to give up
          signal: AbortSignal.timeout(20000),
        })
        res.statusCode = r.status
        res.setHeader('content-type', r.headers.get('content-type') ?? 'application/json')
        res.end(Buffer.from(await r.arrayBuffer()))
      } catch {
        res.statusCode = 503
        res.setHeader('content-type', 'application/json')
        res.end('{"ok":false,"error":"bench-server not running"}')
      }
    })
  }
  return {
    name: 'bench-api-bridge',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  }
}

/** Serves docs/index.html and docs/assets/*.png at /docs/ in both dev and preview modes. */
function serveDocs() {
  const handler = (req, res, next) => {
    const p = (req.url ?? '').split('?')[0]
    if (p === '/docs') {
      res.statusCode = 302
      res.setHeader('location', '/docs/')
      return res.end()
    }
    if (p === '/docs/' || p === '/docs/index.html') {
      res.setHeader('content-type', 'text/html; charset=utf-8')
      return res.end(readFileSync(path.join(ROOT_DIR, 'docs', 'index.html')))
    }
    const m = /^\/docs\/assets\/([\w.-]+\.png)$/.exec(p)
    if (m) {
      try {
        res.setHeader('content-type', 'image/png')
        return res.end(readFileSync(path.join(ROOT_DIR, 'docs', 'assets', m[1])))
      } catch {
        res.statusCode = 404
        return res.end()
      }
    }
    next()
  }
  return {
    name: 'serve-docs',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  }
}

export default defineConfig({
  plugins: [react(), isolationOnEveryResponse(), benchApiBridge(), serveDocs()],
  // Listen on the IPv4 loopback, not the NAME "localhost": on machines where localhost resolves to something else
  // (seen: an /etc/hosts or DNS entry pointing it at a public address) Vite fails with EADDRNOTAVAIL.
  // `npm run dev -- --host` still opens it to the network when you want that.
  server: { host: '127.0.0.1', port: 5173, headers: isolationHeaders },
  preview: { host: '127.0.0.1', port: 4173, headers: isolationHeaders },
  worker: { format: 'es' },
  optimizeDeps: {
    // The extensions spawn their own inline workers / WASM; keep them out of pre-bundling.
    exclude: [
      '@mediabunny/aac-encoder',
      '@mediabunny/mp3-encoder',
      '@mediabunny/flac-encoder',
      '@mediabunny/prores',
      '@mediabunny/ac3',
      '@mediabunny/dts',
      '@mediabunny/truehd',
    ],
  },
})
