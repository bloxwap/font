// Assembles the npm package from the website's committed web fonts (apps/docs/public), which
// `bun run fonts:build` produces. Run by `npm pack` / `npm publish` (prepack); output is gitignored.
//
//   fonts/<PS>/<PS>[-Italic]-Variable.woff2   every family's variable WOFF2 (the files the website serves)
//   bloxwap-font.css          the website stylesheet: one family name per style, companions via unicode-range
//   sans-scripts.css          "Bloxwap Sans Scripts": the Sans companions, used as next/font fallback (src/sans.js)
//   mono-scripts.css          "Bloxwap Mono Scripts": the same for Mono (src/mono.js)
//   LICENSE                   SIL Open Font License 1.1
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const pkg = fileURLToPath(new URL('..', import.meta.url));
const repo = join(pkg, '../..');
const pub = join(repo, 'apps/docs/public');

async function syncFile(src, dst) {
  const [srcStat, dstStat] = await Promise.all([stat(src), stat(dst).catch(() => null)]);
  if (dstStat && dstStat.size === srcStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) {
    const [a, b] = await Promise.all([readFile(src), readFile(dst)]);
    if (a.equals(b)) return;
  }
  await copyFile(src, dst, fsConstants.COPYFILE_FICLONE);
}

// Bundlers resolve url() and next/font paths literally, so the package drops the axis brackets from file names:
// BloxwapSans[wght].woff2 -> BloxwapSans-Variable.woff2, BloxwapPixel-Italic[ROND,wght].woff2 -> BloxwapPixel-Italic-Variable.woff2.
const packaged = (file) => file.replace(/\[[A-Za-z,]+\](?=\.)/, '-Variable');
const families = (await readdir(join(pub, 'fonts'))).sort();
await mkdir(join(pkg, 'fonts'), { recursive: true });
const existingFamilies = await readdir(join(pkg, 'fonts')).catch(() => []);
const familySet = new Set(families);
await Promise.all([
  ...existingFamilies.filter((f) => !familySet.has(f)).map((f) => rm(join(pkg, 'fonts', f), { recursive: true, force: true })),
  ...families.map(async (family) => {
    const famDir = join(pkg, 'fonts', family);
    await mkdir(famDir, { recursive: true });
    const variable = join(pub, 'fonts', family, 'variable');
    const desired = new Map();
    for (const entry of await readdir(variable, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.woff2')) {
        desired.set(packaged(entry.name), join(variable, entry.name));
      } else if (entry.name === 'subsets' && entry.isDirectory()) {
        for (const file of await readdir(join(variable, 'subsets'))) {
          if (file.endsWith('.woff2')) desired.set(packaged(file), join(variable, 'subsets', file));
        }
      }
    }
    desired.set('LICENSE', join(repo, 'LICENSE'));
    const existing = await readdir(famDir).catch(() => []);
    await Promise.all([
      ...existing.filter((f) => !desired.has(f)).map((f) => rm(join(famDir, f), { recursive: true, force: true })),
      ...[...desired.entries()].map(([name, src]) => syncFile(src, join(famDir, name))),
    ]);
  }),
]);

const header = (title) => `/*\n * ${title}\n * @bloxwap/font — https://bloxwap.github.io/font/ — SIL Open Font License 1.1. © 2026 Bloxwap, Inc.\n */\n`;
// Package-relative URLs: no cache-busting query (the npm version does that) and no variable/ folder.
const site = (await readFile(join(pub, 'bloxwap-font.css'), 'utf8'))
  .replace(/url\("fonts\/([^/]+)\/variable\/(?:subsets\/)?([^"?]+)(?:\?[^"]*)?"\)/g, (_, family, file) => `url("./fonts/${family}/${packaged(decodeURIComponent(file))}")`);
const faces = site.match(/@font-face \{[^}]*\}/g) ?? [];
if (faces.length < 3) throw new Error(`expected @font-face rules in bloxwap-font.css, found ${faces.length}`);

const writes = [
  writeFile(join(pkg, 'bloxwap-font.css'), site.replace(/^\/\*[\s\S]*?\*\/\n/, header('Every Bloxwap Font family. Companion scripts load only when a page uses them (unicode-range).'))),
  syncFile(join(repo, 'LICENSE'), join(pkg, 'LICENSE')),
];
for (const [style, ps] of [['Sans', 'BloxwapSans'], ['Mono', 'BloxwapMono']]) {
  // The companion faces of "Bloxwap <style>" (their file isn't the core font), renamed so next/font can list them as a fallback.
  const companions = faces.filter((f) => f.includes(`font-family: "Bloxwap ${style}";`) && !f.includes(`url("./fonts/${ps}/`))
    .map((f) => f.replace(`font-family: "Bloxwap ${style}";`, `font-family: "Bloxwap ${style} Scripts";`));
  if (!companions.length) throw new Error(`no ${style} companion faces found`);
  writes.push(writeFile(join(pkg, `${style.toLowerCase()}-scripts.css`), header(`"Bloxwap ${style} Scripts": Arabic, Hebrew, Armenian, Georgian and CJK companions for Bloxwap ${style}, each downloaded only when a page uses its script.`) + companions.join('\n') + '\n'));
}

// Explicit CSS entries retain existing Unicode ranges, including locale-sensitive CJK ordering.
await rm(join(pkg, 'css'), { recursive: true, force: true });
await mkdir(join(pkg, 'css'), { recursive: true });
const groups = new Map();
for (const face of faces) {
  const family = /font-family: "([^"]+)"/.exec(face)[1];
  const ps = /url\("\.\/fonts\/([^/]+)\//.exec(face)[1];
  const role = family.includes('Mono') ? 'mono' : family.includes('Pixel') ? 'pixel' : 'sans';
  const suffix = ps.replace(/^Bloxwap(?:Sans|Mono|Pixel)/, '');
  const script = ({Arabic:'arabic', Hebrew:'hebrew', Armenian:'armenian', Georgian:'georgian', JP:'jp', KR:'kr', SC:'sc'})[suffix] ?? 'core';
  // Named companion aliases belong only to their script entry.
  for (const key of [role, `${role}-${script}`]) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(face.replaceAll('"./fonts/', '"../fonts/'));
  }
}
for (const [key, rules] of groups) writes.push(writeFile(join(pkg, 'css', `${key}.css`), header(key) + rules.join('\n') + '\n'));
// Complete core entry points preserve the original self-hosting option and keep
// every manifest web face addressable through a CSS export.
for (const role of ['sans', 'mono', 'pixel']) {
  const complete = groups.get(`${role}-core`).filter((face) => face.includes('.latin.woff2'))
    .map((face) => face.replace('.latin.woff2', '.woff2').replace(/\n  unicode-range: [^;]+;/, ''));
  writes.push(writeFile(join(pkg, 'css', `${role}-full.css`), header(`${role}: complete core fonts`) + complete.join('\n') + '\n'));
}
await Promise.all(writes);
console.log(`@bloxwap/font: ${faces.length} @font-face rules, ${families.length} families`);
// Keep native output for the source/output hash-checked cache in faces.py.
const { execFileSync } = await import('node:child_process');
execFileSync(process.env.FONT_PYTHON ?? 'python3', [join(pkg, 'scripts/faces.py')], {stdio:'inherit'});
