// Static file server over the built dist/ directory (bun runtime).
// Exports createServer(opts) → ServeHandle; CLI: bun tools/serve.ts [port=8181].
// Replaces the old node:http tools/serve.mjs — behavior carried over 1:1
// (MIME map, traversal guard, plain-text 404/400 bodies), plus .map MIME.
import { existsSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServeHandle {
  port: number;
  origin: string;
  stop(): void;
}

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEFAULT_PORT = 8181;

// Carried over from serve.mjs, plus .map (sourcemaps land in dist/).
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

const PLAIN: Record<string, string> = { 'Content-Type': 'text/plain; charset=utf-8' };

const notFound = (): Response => new Response('Not found', { status: 404, headers: PLAIN });

export function createServer(opts?: { root?: string; port?: number; host?: string }): ServeHandle {
  const root = resolve(opts?.root ?? join(REPO_ROOT, 'dist'));
  const host = opts?.host ?? '127.0.0.1';
  const port = opts?.port ?? DEFAULT_PORT;

  const server = Bun.serve({
    port,
    hostname: host,
    async fetch(req: Request): Promise<Response> {
      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(req.url).pathname);
      } catch {
        return new Response('Bad request', { status: 400, headers: PLAIN });
      }
      if (pathname.endsWith('/')) pathname += 'index.html';

      const filePath = join(root, pathname);
      if (!filePath.startsWith(root + sep)) return notFound();

      // Bun.file().exists() is false for directories — mirrors the old
      // server's readFile(EISDIR) → 404.
      const file = Bun.file(filePath);
      if (!(await file.exists())) return notFound();

      const type = MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
      return new Response(file, { headers: { 'Content-Type': type } });
    },
  });

  // server.port is the actually-bound port (Bun assigns it synchronously,
  // including for port: 0) — use it, not the requested port. The ?? fallback
  // is unreachable for TCP servers; bun-types just declares it optional.
  const boundPort = server.port ?? port;
  return {
    port: boundPort,
    origin: `http://${host}:${boundPort}`,
    stop: () => server.stop(),
  };
}

// CLI entry
if (import.meta.main) {
  const port = Number(process.argv[2]) || DEFAULT_PORT;
  const root = join(REPO_ROOT, 'dist');
  if (!existsSync(root)) {
    console.error('dist/ missing — run `bun run build` first');
    process.exit(1);
  }
  const handle = createServer({ root, port });
  console.log(`Serving ${root} at ${handle.origin}`);
}
