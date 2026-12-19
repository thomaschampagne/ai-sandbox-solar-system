// Dependency-free static file server.
// Exports createServer(rootDir, {port}) → http.Server; CLI: node tools/serve.mjs [port=8080]
import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const PLAIN = { 'Content-Type': 'text/plain; charset=utf-8' };

export function createServer(rootDir, { port } = {}) {
  const root = resolve(rootDir);

  const server = createHttpServer(async (req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400, PLAIN).end('Bad request');
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';

    const filePath = join(root, pathname);
    if (!filePath.startsWith(root + sep)) {
      res.writeHead(404, PLAIN).end('Not found');
      return;
    }

    try {
      const body = await readFile(filePath);
      const type = MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type }).end(body);
    } catch {
      res.writeHead(404, PLAIN).end('Not found');
      return;
    }
  });

  if (port !== undefined) server.listen(port, '127.0.0.1');
  return server;
}

// CLI entry
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 8080;
  const root = fileURLToPath(new URL('..', import.meta.url));
  const server = createServer(root, { port });
  server.on('listening', () => {
    console.log(`Serving ${root} at http://127.0.0.1:${server.address().port}`);
  });
}
