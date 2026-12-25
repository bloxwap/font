// Serves the static export under its base path, the way GitHub Pages will.
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.zip': 'application/zip', '.woff': 'font/woff' };

export async function resolveStaticFile(realRoot: string, requestUrl: string, basePath = ''): Promise<{ redirect?: string; file?: string }> {
  const normalizedBase = basePath.replace(/\/+$/, '');
  let path: string;
  try {
    path = decodeURIComponent(new URL(requestUrl, 'http://localhost').pathname);
  } catch {
    throw new Error('Not found');
  }
  if (path.includes('\0')) throw new Error('Not found');
  if (normalizedBase && path === '/') return { redirect: `${normalizedBase}/` };
  if (normalizedBase && path !== normalizedBase && !path.startsWith(`${normalizedBase}/`)) throw new Error('Not found');
  let candidate = resolve(realRoot, `.${path.slice(normalizedBase.length) || '/'}`);
  if (candidate !== realRoot && !candidate.startsWith(realRoot + sep)) throw new Error('Not found');
  if ((await stat(candidate)).isDirectory()) candidate = join(candidate, 'index.html');
  const realFile = await realpath(candidate);
  if (realFile !== realRoot && !realFile.startsWith(realRoot + sep)) throw new Error('Not found');
  if (!(await stat(realFile)).isFile()) throw new Error('Not found');
  return { file: realFile };
}

async function startServer() {
  const root = fileURLToPath(new URL('../out/', import.meta.url)).replace(/\/$/, '');
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  try { await stat(join(root, 'index.html')); } catch { throw new Error('Build the docs first with bun run build.'); }
  const realRoot = await realpath(root);
  const server = createServer(async (request, response) => {
    try {
      const resolved = await resolveStaticFile(realRoot, request.url ?? '/', basePath);
      if (resolved.redirect) { response.writeHead(302, { Location: resolved.redirect }); response.end(); return; }
      const content = await readFile(resolved.file!);
      response.writeHead(200, { 'Content-Type': mime[extname(resolved.file!)] ?? 'application/octet-stream' });
      response.end(content);
    } catch {
      const notFound = await readFile(join(realRoot, '404.html')).catch(() => 'Not Found');
      response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(notFound);
    }
  });
  const rawPort = process.env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 3904;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${JSON.stringify(process.env.PORT)}`);
  }
  server.listen(port, '127.0.0.1', () => console.log(`Static docs preview → http://localhost:${port}${basePath}/`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await startServer();
}
