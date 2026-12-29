// Assembles the npm package from the website's committed web fonts (apps/docs/public), which
// `bun run fonts:build` produces. Run by `npm pack` / `npm publish` (prepack); output is gitignored.
//
//   fonts/<PS>/<PS>[-Italic]-Variable.woff2   every family's variable WOFF2 (the files the website serves)
//   bloxwap-font.css          the website stylesheet: one family name per style, companions via unicode-range
//   sans-scripts.css          "Bloxwap Sans Scripts": the Sans companions, used as next/font fallback (src/sans.js)
//   mono-scripts.css          "Bloxwap Mono Scripts": the same for Mono (src/mono.js)
//   LICENSE                   SIL Open Font License 1.1
import { execFileSync } from 'node:child_process';
import { accessSync, constants as fsConstants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const defaultPkg = fileURLToPath(new URL('..', import.meta.url));

const SCRIPT_BY_SUFFIX = {
  Arabic: 'arabic',
  Hebrew: 'hebrew',
  Armenian: 'armenian',
  Georgian: 'georgian',
  JP: 'jp',
  KR: 'kr',
  SC: 'sc',
};

export function defaultOptions(env = process.env) {
  const pkg = env.BLOXWAP_NPM_PKG || defaultPkg;
  const repo = env.BLOXWAP_NPM_REPO || join(pkg, '../..');
  const pub = env.BLOXWAP_NPM_PUB || join(repo, 'apps/docs/public');
  return { pkg, repo, pub };
}

// Bundlers resolve url() and next/font paths literally, so the package drops the axis brackets from file names:
// BloxwapSans[wght].woff2 -> BloxwapSans-Variable.woff2, BloxwapPixel-Italic[ROND,wght].woff2 -> BloxwapPixel-Italic-Variable.woff2.
export const packaged = (file) => file.replace(/\[[A-Za-z,]+\](?=\.)/, '-Variable');

const SAFE_CSS_SEGMENT = /^[A-Za-z0-9._[\],-]+$/;

export function validateCssAssetSegment(segment, label) {
  if (typeof segment !== 'string' || !segment || segment === '.' || segment.includes('..') || !SAFE_CSS_SEGMENT.test(segment)) {
    throw new Error(`Invalid CSS asset ${label}: ${JSON.stringify(segment)}`);
  }
  return segment;
}

export const header = (title) =>
  `/*\n * ${title}\n * @bloxwap/font — https://bloxwap.github.io/font/ — SIL Open Font License 1.1. © 2026 Bloxwap, Inc.\n */\n`;

export async function syncFile(src, dst) {
  const [srcStat, dstStat] = await Promise.all([stat(src), stat(dst).catch(() => null)]);
  if (dstStat && dstStat.size === srcStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) {
    const [a, b] = await Promise.all([readFile(src), readFile(dst)]);
    if (a.equals(b)) return false;
  }
  await copyFile(src, dst, fsConstants.COPYFILE_FICLONE);
  return true;
}

export async function syncText(dst, content) {
  const existing = await readFile(dst, 'utf8').catch(() => null);
  if (existing === content) return false;
  await writeFile(dst, content);
  return true;
}

export function resolvePython(pkgDir, env = process.env) {
  if (env.FONT_PYTHON) return env.FONT_PYTHON;
  const venvPython = join(pkgDir, '../font/.venv/bin/python');
  try {
    accessSync(venvPython, fsConstants.X_OK);
    return venvPython;
  } catch {
    return 'python3';
  }
}

export function runFaces(pkgDir, python = resolvePython(pkgDir)) {
  execFileSync(python, [join(pkgDir, 'scripts/faces.py')], { stdio: 'inherit' });
}

export async function assemblePackage(options = {}) {
  const defaults = defaultOptions();
  const pkg = options.pkg ?? defaults.pkg;
  const repo = options.repo ?? defaults.repo;
  const pub = options.pub ?? defaults.pub;
  const execFaces = options.runFaces ?? runFaces;

  const fontsDir = join(pkg, 'fonts');
  const cssDir = join(pkg, 'css');
  const [familiesRaw, siteRaw] = await Promise.all([
    readdir(join(pub, 'fonts'), { withFileTypes: true }),
    readFile(join(pub, 'bloxwap-font.css'), 'utf8'),
    mkdir(fontsDir, { recursive: true }),
    mkdir(cssDir, { recursive: true }),
  ]);
  const families = familiesRaw.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

  // Package-relative URLs: no cache-busting query (the npm version does that) and no variable/ folder.
  const site = siteRaw.replace(
    /url\("fonts\/([^/]+)\/variable\/(?:subsets\/)?([^"?]+)(?:\?[^"]*)?"\)/g,
    (_, family, file) => {
      const safeFamily = validateCssAssetSegment(family, 'family');
      let decodedFile;
      try {
        decodedFile = decodeURIComponent(file);
      } catch {
        throw new Error(`Invalid CSS asset filename: ${JSON.stringify(file)}`);
      }
      const safeFile = validateCssAssetSegment(packaged(decodedFile), 'filename');
      return `url("./fonts/${safeFamily}/${safeFile}")`;
    },
  );
  const faces = site.replace(/\/\*[\s\S]*?\*\//g, '').match(/@font-face\s*\{[^}]*\}/g) ?? [];
  if (faces.length < 3) throw new Error(`expected @font-face rules in bloxwap-font.css, found ${faces.length}`);

  const cssFiles = new Map();
  const groups = new Map();
  for (const face of faces) {
    const familyMatch = /font-family:\s*"([^"]+)"/.exec(face);
    if (!familyMatch) throw new Error(`Malformed @font-face rule (missing font-family): ${face}`);
    const psMatch = /url\("\.\/fonts\/([^/]+)\/([^"]+)"\)/.exec(face);
    if (!psMatch) throw new Error(`Malformed @font-face rule (missing font url): ${face}`);
    const family = familyMatch[1];
    const ps = validateCssAssetSegment(psMatch[1], 'family');
    validateCssAssetSegment(psMatch[2], 'filename');
    const role = family.includes('Mono') ? 'mono' : family.includes('Pixel') ? 'pixel' : 'sans';
    const suffix = ps.replace(/^Bloxwap(?:Sans|Mono|Pixel)/, '');
    const script = Object.hasOwn(SCRIPT_BY_SUFFIX, suffix) ? SCRIPT_BY_SUFFIX[suffix] : 'core';
    // Named companion aliases belong only to their script entry.
    for (const key of [role, `${role}-${script}`]) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(face.replaceAll('"./fonts/', '"../fonts/'));
    }
  }
  for (const [key, rules] of groups) {
    cssFiles.set(`${key}.css`, header(key) + rules.join('\n') + '\n');
  }
  // Complete core entry points preserve the original self-hosting option and keep
  // every manifest web face addressable through a CSS export.
  for (const role of ['sans', 'mono', 'pixel']) {
    const core = groups.get(`${role}-core`);
    if (!core?.length) throw new Error(`no ${role} core faces found`);
    const complete = core.filter((face) => face.includes('.latin.woff2'))
      .map((face) => face
        .replace('.latin.woff2', '.woff2')
        .replace(/;?\s*unicode-range:\s*[^;}]+;?/g, (match) => (match.startsWith(';') && match.endsWith(';') ? ';' : '')));
    if (!complete.length) throw new Error(`no ${role} latin core faces found for ${role}-full.css`);
    cssFiles.set(`${role}-full.css`, header(`${role}: complete core fonts`) + complete.join('\n') + '\n');
  }

  // Compact latin-basic CSS entry points when the subset WOFF2s are shipped for Sans/Mono.
  const latinBasicByRole = new Map([['sans', 'BloxwapSans'], ['mono', 'BloxwapMono']]);
  for (const [role, ps] of latinBasicByRole) {
    const subsetsDir = join(pub, 'fonts', ps, 'variable', 'subsets');
    const subsetEntries = await readdir(subsetsDir).catch(() => []);
    const basicFiles = new Set(subsetEntries.filter((f) => f.endsWith('.latin-basic.woff2')).map(packaged));
    if (!basicFiles.size) continue;
    const core = groups.get(`${role}-core`) ?? [];
    const basicRules = core
      .filter((face) => face.includes('.latin.woff2'))
      .map((face) => face
        .replace('.latin.woff2', '.latin-basic.woff2')
        .replace(/unicode-range:\s*[^;}]+/, 'unicode-range:U+0000-00FF,U+2013-2014,U+2018-201D,U+2022,U+2026,U+20AC,U+2122,U+2190-2194,U+21D2,U+2212,U+FEFF,U+FFFD'))
      .filter((face) => {
        const match = /url\("\.\.\/fonts\/[^/]+\/([^"]+)"\)/.exec(face);
        return match && basicFiles.has(match[1]);
      });
    if (basicRules.length) {
      cssFiles.set(`${role}-latin-basic.css`, header(`${role}: compact latin-basic subset`) + basicRules.join('\n') + '\n');
    }
  }

  const companionFiles = [];
  for (const [style, ps] of [['Sans', 'BloxwapSans'], ['Mono', 'BloxwapMono']]) {
    // The companion faces of "Bloxwap <style>" (their file isn't the core font), renamed so next/font can list them as a fallback.
    const familyRe = new RegExp(`font-family:\\s*"Bloxwap ${style}"`);
    const companions = faces
      .filter((f) => familyRe.test(f) && !f.includes(`url("./fonts/${ps}/`))
      .map((f) => f.replace(familyRe, `font-family:"Bloxwap ${style} Scripts"`));
    if (!companions.length) throw new Error(`no ${style} companion faces found`);
    companionFiles.push([
      join(pkg, `${style.toLowerCase()}-scripts.css`),
      header(`"Bloxwap ${style} Scripts": Arabic, Hebrew, Armenian, Georgian and CJK companions for Bloxwap ${style}, each downloaded only when a page uses its script.`) + companions.join('\n') + '\n',
    ]);
  }

  const [existingFamilies, existingCss] = await Promise.all([readdir(fontsDir), readdir(cssDir)]);
  const familySet = new Set(families);

  await Promise.all([
    ...existingFamilies
      .filter((f) => !familySet.has(f))
      .map((f) => rm(join(fontsDir, f), { recursive: true, force: true })),
    ...families.map(async (family) => {
      const famDir = join(fontsDir, family);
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
      const existing = await readdir(famDir);
      await Promise.all([
        ...existing
          .filter((f) => !desired.has(f))
          .map((f) => rm(join(famDir, f), { recursive: true, force: true })),
        ...[...desired.entries()].map(([name, src]) => syncFile(src, join(famDir, name))),
      ]);
    }),
    ...existingCss
      .filter((f) => !cssFiles.has(f))
      .map((f) => rm(join(cssDir, f), { recursive: true, force: true })),
    ...[...cssFiles.entries()].map(([name, content]) => syncText(join(cssDir, name), content)),
    syncText(
      join(pkg, 'bloxwap-font.css'),
      site.replace(/^\/\*[\s\S]*?\*\/\n/, header('Every Bloxwap Font family. Companion scripts load only when a page uses them (unicode-range).')),
    ),
    syncFile(join(repo, 'LICENSE'), join(pkg, 'LICENSE')),
    ...companionFiles.map(([dst, content]) => syncText(dst, content)),
  ]);

  console.log(`@bloxwap/font: ${faces.length} @font-face rules, ${families.length} families`);
  // Keep native output for the source/output hash-checked cache in faces.py.
  execFaces(pkg);
  return { faces: faces.length, families: families.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await assemblePackage();
}
