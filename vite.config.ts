import { defineConfig, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { spawn } from 'node:child_process';
import http from 'node:http';

// Module-level flag: prevents spawning a second backend if configureServer
// is called more than once in the same Vite process (e.g. on HMR config reload).
let backendStarted = false;

// Start the backend alongside the Vite server so API calls always work.
// Uses the existing /api/health endpoint to detect whether ManaBill is already
// running before spawning, so a second `npm run dev` in a new terminal never
// causes EADDRINUSE.
function startBackend(viteServer: ViteDevServer): void {
  if (backendStarted) return;
  backendStarted = true;

  // Health-check: distinguish ManaBill from an unrelated service on port 3000.
  // /api/health returns { ok: true, sarvamConfigured: boolean } — no other service
  // would return this exact shape, so we can safely identify ManaBill.
  const req = http.get(
    'http://127.0.0.1:3000/api/health',
    { timeout: 1500 },
    (res) => {
      let body = '';
      res.on('data', (c: Buffer) => { body += c.toString(); });
      res.on('end', () => {
        try {
          const json = JSON.parse(body) as Record<string, unknown>;
          if (json.ok === true && typeof json.sarvamConfigured === 'boolean') {
            console.log('[ManaBill] backend already running on :3000, skipping spawn.');
            return; // genuine ManaBill — reuse it
          }
        } catch { /* fall through */ }
        // Port 3000 is occupied by an unrelated service.
        console.error(
          '[ManaBill] ERROR: port 3000 is occupied by an unrelated service. ' +
          'Stop it and re-run npm run dev.',
        );
        backendStarted = false;
      });
    },
  );
  req.on('error', () => {
    // ECONNREFUSED — port is free, safe to spawn.
    spawnBackend(viteServer);
  });
  req.on('timeout', () => {
    req.destroy();
    console.error(
      '[ManaBill] ERROR: something on port 3000 is not responding. ' +
      'Stop it and re-run npm run dev.',
    );
    backendStarted = false;
  });
}

function spawnBackend(viteServer: ViteDevServer): void {
  // --env-file-if-exists=.env loads the project .env into the backend process
  // in development. The flag is a Node 20.6+ / tsx built-in — no dotenv package
  // needed. The *-if-exists variant is used so the command works unchanged in
  // Docker/CI where .env is intentionally absent and vars come from the environment.
  const proc = spawn('npx', ['tsx', '--env-file-if-exists=.env', 'server/index.ts'], {
    stdio: 'inherit',
    env: { ...process.env, PORT: '3000' },
  });
  proc.on('error', (err) => {
    console.warn('ManaBill backend spawn failed:', err.message);
  });

  // Kill the child when Vite's HTTP server closes. This fires in both the normal
  // Ctrl+C shutdown path AND in Vitest teardown (which calls vite.close() without
  // process.exit()), fixing the "close timed out after 10000ms" Vitest warning.
  viteServer.httpServer?.once('close', () => {
    try { proc.kill(); } catch { /* already gone */ }
  });

  // Signal handlers cover the case where the process is terminated directly
  // (IDE stop button, kill PID) rather than via vite.close().
  const shutdown = () => {
    try { proc.kill(); } catch { /* already gone */ }
  };
  process.on('SIGINT', () => { shutdown(); process.exit(0); });
  process.on('SIGTERM', () => { shutdown(); process.exit(0); });
  process.on('exit', shutdown);
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'manabill-backend',
      configureServer(server: ViteDevServer) {
        startBackend(server);
        void server;
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/api/voice/stream': {
        target: 'ws://localhost:3000',
        ws: true,
      },
    },
  },
});
