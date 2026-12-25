// Runs before dev/build: the site reads public/data/*.json and public/fonts at build time.
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const pub = fileURLToPath(new URL('../public/', import.meta.url));
const missing: string[] = [];
for (const path of ['data/index.json', 'data/sans.json', 'data/sans.glyphs.json', 'bloxwap-font.css', 'fonts/BloxwapSans/variable']) {
  try { await stat(pub + path); } catch { missing.push(path); }
}
try { await stat(fileURLToPath(new URL('../lib/font-version.ts', import.meta.url))); } catch { missing.push('lib/font-version.ts'); }
if (missing.length) {
  console.error(`Missing generated font data: ${missing.join(', ')}.
From the repository root, build the fonts or refresh the website copies:
  bun run fonts:setup      # once: Python toolchain in packages/font/.venv
  bun run fonts:build      # build every family (writes apps/docs/public)
  bun run fonts:web        # re-package existing builds for the website
  bun run docs:data        # data only`);
  process.exit(1);
}

// Download URLs must identify the same immutable release as the source lock.
const lock = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../../../packages/npm/static-sources.json', import.meta.url), 'utf8'));
if (!lock || typeof lock !== 'object' || !lock.families || typeof lock.families !== 'object' || Array.isArray(lock.families)) {
  throw new Error('Malformed packages/npm/static-sources.json');
}
const { RELEASE_TAG } = await import('../lib/release-version');
if (Object.values(lock.families).some((entry) => !entry || typeof entry !== 'object' || (entry as { tag?: unknown }).tag !== RELEASE_TAG)) {
  throw new Error('Download release and static source pins differ; update lib/release-version.ts');
}

// A stale version constant must never bless a mixture of old metadata and new fonts.
const { createHash } = await import('node:crypto');
const { readdir, readFile } = await import('node:fs/promises');
const { FONT_VERSION } = await import('../lib/font-version');
async function fontPaths(directory: string): Promise<string[]> {
  const entries = await readdir(pub + directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return fontPaths(path);
    return path.endsWith('.woff2') ? [path] : [];
  }));
  return nested.flat();
}
const sortedPaths = (await fontPaths('fonts')).sort();
const buffers = await Promise.all(sortedPaths.map((path) => readFile(pub + path)));
const hash = createHash('sha1');
for (let i = 0; i < sortedPaths.length; i++) {
  hash.update(sortedPaths[i]!);
  hash.update(buffers[i]!);
}
if (hash.digest('hex').slice(0, 10) !== FONT_VERSION) {
  throw new Error('Hosted fonts changed without regenerating the stylesheet and metadata');
}
