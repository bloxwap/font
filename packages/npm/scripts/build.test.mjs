import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assemblePackage,
  defaultOptions,
  header,
  packaged,
  runFaces,
  syncFile,
  syncText,
  validateCssAssetSegment,
} from './build.mjs';

const buildScript = fileURLToPath(new URL('build.mjs', import.meta.url));

async function withTempFixture(fn) {
  const root = await mkdtemp(join(tmpdir(), 'bloxwap-font-build-'));
  const repo = join(root, 'repo');
  const pkg = join(repo, 'packages/npm');
  const pub = join(repo, 'apps/docs/public');
  await mkdir(join(pkg, 'scripts'), { recursive: true });
  await mkdir(join(pub, 'fonts'), { recursive: true });
  await writeFile(join(repo, 'LICENSE'), 'SIL Open Font License 1.1\n');

  const createFamily = async (name, files, subsets = []) => {
    const varDir = join(pub, 'fonts', name, 'variable');
    await mkdir(varDir, { recursive: true });
    for (const file of files) {
      await writeFile(join(varDir, file), `font:${name}:${file}`);
    }
    if (subsets.length) {
      await mkdir(join(varDir, 'subsets'), { recursive: true });
      for (const file of subsets) {
        await writeFile(join(varDir, 'subsets', file), `subset:${name}:${file}`);
      }
    }
  };

  await createFamily(
    'BloxwapSans',
    ['BloxwapSans[wght].woff2', 'LICENSE'],
    ['BloxwapSans[wght].latin.woff2', 'README.txt'],
  );
  // Extra non-subsets subdirectory exercises the non-matching entry branch.
  await mkdir(join(pub, 'fonts/BloxwapSans/variable/notes'), { recursive: true });
  await createFamily(
    'BloxwapMono',
    ['BloxwapMono[wght].woff2'],
    ['BloxwapMono[wght].latin.woff2'],
  );
  await createFamily(
    'BloxwapPixel',
    ['BloxwapPixel[ROND,wght].woff2'],
    ['BloxwapPixel[ROND,wght].latin.woff2'],
  );
  await createFamily('BloxwapSansArabic', ['BloxwapSansArabic[wght].woff2']);
  await createFamily('BloxwapMonoJP', ['BloxwapMonoJP[wght].woff2']);

  const css = [
    '/* Generated website stylesheet */',
    `@font-face {
  font-family: "Bloxwap Sans";
  src: url("fonts/BloxwapSans/variable/subsets/BloxwapSans%5Bwght%5D.latin.woff2?v=abc") format("woff2");
  font-weight: 100 900;
  unicode-range: U+0000-00FF;
}`,
    `@font-face {
  font-family: "Bloxwap Sans";
  src: url("fonts/BloxwapSansArabic/variable/BloxwapSansArabic%5Bwght%5D.woff2?v=abc") format("woff2");
  font-weight: 100 900;
  unicode-range: U+0600-06FF;
}`,
    `@font-face {
  font-family: "Bloxwap Mono";
  src: url("fonts/BloxwapMono/variable/subsets/BloxwapMono%5Bwght%5D.latin.woff2?v=abc") format("woff2");
  font-weight: 100 900;
  unicode-range: U+0000-00FF;
}`,
    `@font-face {
  font-family: "Bloxwap Mono";
  src: url("fonts/BloxwapMonoJP/variable/BloxwapMonoJP%5Bwght%5D.woff2?v=abc") format("woff2");
  font-weight: 100 900;
  unicode-range: U+3000-30FF;
}`,
    `@font-face {
  font-family: "Bloxwap Pixel";
  src: url("fonts/BloxwapPixel/variable/subsets/BloxwapPixel%5BROND,wght%5D.latin.woff2?v=abc") format("woff2");
  font-weight: 100 900;
  unicode-range: U+0000-00FF;
}`,
  ].join('\n') + '\n';
  await writeFile(join(pub, 'bloxwap-font.css'), css);

  try {
    return await fn({ root, repo, pkg, pub, css });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('packaged renames variable axis brackets and preserves static names', () => {
  assert.equal(packaged('BloxwapSans[wght].woff2'), 'BloxwapSans-Variable.woff2');
  assert.equal(packaged('BloxwapPixel-Italic[ROND,wght].latin.woff2'), 'BloxwapPixel-Italic-Variable.latin.woff2');
  assert.equal(packaged('LICENSE'), 'LICENSE');
});

test('validateCssAssetSegment and assemblePackage reject CSS injection and path traversal', async () => {
  assert.equal(validateCssAssetSegment('BloxwapSans-Variable.woff2', 'filename'), 'BloxwapSans-Variable.woff2');
  for (const bad of ['', '.', null, 123, '../escape.woff2', 'a/b.woff2', 'a\\b.woff2', 'foo");body{color:red', 'line\nbreak.woff2']) {
    assert.throws(() => validateCssAssetSegment(bad, 'filename'), /Invalid CSS asset filename/);
  }
  await withTempFixture(async ({ repo, pkg, pub }) => {
    await writeFile(
      join(pub, 'bloxwap-font.css'),
      '@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/BloxwapSans%22%29%3B.woff2") format("woff2"); }\n',
    );
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      /Invalid CSS asset filename/,
    );

    await writeFile(
      join(pub, 'bloxwap-font.css'),
      '@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/..%2Fescape.woff2") format("woff2"); }\n',
    );
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      /Invalid CSS asset filename/,
    );
  });
});

test('header and defaultOptions compute expected metadata and fallback paths', () => {
  assert.match(header('Test Title'), /^\/\*\n \* Test Title\n/);
  const defaults = defaultOptions({});
  assert.ok(defaults.pkg.endsWith('/packages/npm') || defaults.pkg.endsWith('/packages/npm/'));
  assert.equal(defaults.repo, join(defaults.pkg, '../..'));
  assert.equal(defaults.pub, join(defaults.repo, 'apps/docs/public'));

  const custom = defaultOptions({
    BLOXWAP_NPM_PKG: '/tmp/custom-pkg',
    BLOXWAP_NPM_REPO: '/tmp/custom-repo',
    BLOXWAP_NPM_PUB: '/tmp/custom-pub',
  });
  assert.deepEqual(custom, {
    pkg: '/tmp/custom-pkg',
    repo: '/tmp/custom-repo',
    pub: '/tmp/custom-pub',
  });
});

test('syncFile and syncText skip unchanged outputs and overwrite changed bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bloxwap-font-sync-'));
  try {
    const src = join(dir, 'src.bin');
    const dst = join(dir, 'dst.bin');
    await writeFile(src, 'abcdef');
    assert.equal(await syncFile(src, dst), true);
    assert.equal(await readFile(dst, 'utf8'), 'abcdef');

    // Same size & newer mtime & identical content -> skip copy.
    const future = new Date(Date.now() + 10_000);
    await utimes(dst, future, future);
    assert.equal(await syncFile(src, dst), false);

    // Same size & newer mtime & different content -> re-copy.
    await writeFile(dst, 'uvwxyz');
    await utimes(dst, future, future);
    assert.equal(await syncFile(src, dst), true);
    assert.equal(await readFile(dst, 'utf8'), 'abcdef');

    // Different size -> re-copy.
    await writeFile(src, 'abcdefgh');
    assert.equal(await syncFile(src, dst), true);
    assert.equal(await readFile(dst, 'utf8'), 'abcdefgh');

    const txt = join(dir, 'out.css');
    assert.equal(await syncText(txt, 'a{}'), true);
    assert.equal(await syncText(txt, 'a{}'), false);
    assert.equal(await syncText(txt, 'b{}'), true);
    assert.equal(await readFile(txt, 'utf8'), 'b{}');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('assemblePackage syncs fonts, rewrites CSS exports, prunes stale files, and skips unchanged writes on warm runs', async () => {
  await withTempFixture(async ({ repo, pkg, pub }) => {
    // Seed stale family, stale font file, and stale CSS file to verify cleanup.
    await mkdir(join(pkg, 'fonts/StaleFamily'), { recursive: true });
    await writeFile(join(pkg, 'fonts/StaleFamily/old.woff2'), 'stale');
    await mkdir(join(pkg, 'fonts/BloxwapSans'), { recursive: true });
    await writeFile(join(pkg, 'fonts/BloxwapSans/obsolete.woff2'), 'stale');
    await mkdir(join(pkg, 'css'), { recursive: true });
    await writeFile(join(pkg, 'css/obsolete.css'), '/* stale */');

    const facesCalls = [];
    const first = await assemblePackage({
      pkg,
      repo,
      pub,
      runFaces: (dir) => facesCalls.push(dir),
    });
    assert.deepEqual(first, { faces: 5, families: 5 });
    assert.deepEqual(facesCalls, [pkg]);

    const fontDirs = (await readdir(join(pkg, 'fonts'))).sort();
    assert.deepEqual(fontDirs, ['BloxwapMono', 'BloxwapMonoJP', 'BloxwapPixel', 'BloxwapSans', 'BloxwapSansArabic']);
    const sansFiles = (await readdir(join(pkg, 'fonts/BloxwapSans'))).sort();
    assert.deepEqual(sansFiles, ['BloxwapSans-Variable.latin.woff2', 'BloxwapSans-Variable.woff2']);

    const cssFiles = (await readdir(join(pkg, 'css'))).sort();
    assert.deepEqual(cssFiles, [
      'mono-core.css',
      'mono-full.css',
      'mono-jp.css',
      'mono.css',
      'pixel-core.css',
      'pixel-full.css',
      'pixel.css',
      'sans-arabic.css',
      'sans-core.css',
      'sans-full.css',
      'sans.css',
    ]);

    const mainCss = await readFile(join(pkg, 'bloxwap-font.css'), 'utf8');
    assert.ok(mainCss.includes('url("./fonts/BloxwapSans/BloxwapSans-Variable.latin.woff2")'));
    assert.ok(!mainCss.includes('?v=abc'));
    assert.ok(mainCss.includes('Every Bloxwap Font family.'));

    const sansScripts = await readFile(join(pkg, 'sans-scripts.css'), 'utf8');
    assert.match(sansScripts, /font-family:\s*"Bloxwap Sans Scripts"/);
    assert.ok(!sansScripts.includes('BloxwapSans/'));

    const monoScripts = await readFile(join(pkg, 'mono-scripts.css'), 'utf8');
    assert.match(monoScripts, /font-family:\s*"Bloxwap Mono Scripts"/);
    assert.ok(monoScripts.includes('BloxwapMonoJP'));

    const sansFull = await readFile(join(pkg, 'css/sans-full.css'), 'utf8');
    assert.ok(sansFull.includes('url("../fonts/BloxwapSans/BloxwapSans-Variable.woff2")'));
    assert.ok(!sansFull.includes('unicode-range:'));

    // Warm run should succeed idempotently and preserve mtime on unchanged CSS.
    const cssPath = join(pkg, 'css/sans-core.css');
    const beforeMtime = (await stat(cssPath)).mtimeMs;
    const second = await assemblePackage({
      pkg,
      repo,
      pub,
      runFaces: (dir) => facesCalls.push(dir),
    });
    assert.deepEqual(second, { faces: 5, families: 5 });
    assert.equal((await stat(cssPath)).mtimeMs, beforeMtime);
  });
});

test('assemblePackage validates @font-face count and required companion scripts', async () => {
  await withTempFixture(async ({ repo, pkg, pub }) => {
    await writeFile(join(pub, 'bloxwap-font.css'), '/* empty */\n');
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      /expected @font-face rules in bloxwap-font\.css, found 0/,
    );

    await writeFile(
      join(pub, 'bloxwap-font.css'),
      '@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/BloxwapSans%5Bwght%5D.woff2") format("woff2"); }\n',
    );
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      /expected @font-face rules in bloxwap-font\.css, found 1/,
    );

    // 3 rules but missing Sans companions.
    const noSansCompanions = [
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/subsets/BloxwapSans%5Bwght%5D.latin.woff2") format("woff2"); unicode-range: U+0000-00FF; }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMono/variable/subsets/BloxwapMono%5Bwght%5D.latin.woff2") format("woff2"); unicode-range: U+0000-00FF; }`,
      `@font-face { font-family: "Bloxwap Pixel"; src: url("fonts/BloxwapPixel/variable/subsets/BloxwapPixel%5BROND,wght%5D.latin.woff2") format("woff2"); unicode-range: U+0000-00FF; }`,
    ].join('\n');
    await writeFile(join(pub, 'bloxwap-font.css'), noSansCompanions);
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      /no Sans companion faces found/,
    );

    // Missing Mono companions after valid Sans companions must not leak sans-scripts.css or reject unhandled.
    const noMonoCompanions = [
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/subsets/BloxwapSans%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSansArabic/variable/BloxwapSansArabic%5Bwght%5D.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMono/variable/subsets/BloxwapMono%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Pixel"; src: url("fonts/BloxwapPixel/variable/subsets/BloxwapPixel%5BROND,wght%5D.latin.woff2") format("woff2"); }`,
    ].join('\n');
    await writeFile(join(pub, 'bloxwap-font.css'), noMonoCompanions);
    let unhandled = null;
    const onUnhandled = (err) => { unhandled = err; };
    process.on('unhandledRejection', onUnhandled);
    try {
      await assert.rejects(
        assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
        /no Mono companion faces found/,
      );
      await new Promise((r) => setImmediate(r));
      assert.equal((await readdir(pkg)).includes('sans-scripts.css'), false);
      await mkdir(join(pkg, 'sans-scripts.css'), { recursive: true });
      await assert.rejects(
        assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
        /no Mono companion faces found/,
      );
      await new Promise((r) => setImmediate(r));
      assert.equal(unhandled, null);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      await rm(join(pkg, 'sans-scripts.css'), { recursive: true, force: true });
    }

    // Object.prototype suffix (e.g. toString) must fall back to core, not create bogus CSS files.
    const protoSuffix = [
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/subsets/BloxwapSans%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSanstoString/variable/BloxwapSanstoString%5Bwght%5D.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMono/variable/subsets/BloxwapMono%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMonoJP/variable/BloxwapMonoJP%5Bwght%5D.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Pixel"; src: url("fonts/BloxwapPixel/variable/subsets/BloxwapPixel%5BROND,wght%5D.latin.woff2") format("woff2"); }`,
    ].join('\n');
    await writeFile(join(pub, 'bloxwap-font.css'), protoSuffix);
    await assemblePackage({ pkg, repo, pub, runFaces: () => {} });
    const protoCssFiles = await readdir(join(pkg, 'css'));
    assert.equal(protoCssFiles.some((f) => f.includes('function') || f.includes('toString')), false);

    // Malformed percent-encoding throws a validation Error rather than raw URIError.
    await writeFile(
      join(pub, 'bloxwap-font.css'),
      '@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/BloxwapSans%ZZ.woff2") format("woff2"); }\n'.repeat(3),
    );
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      (err) => err instanceof Error && !(err instanceof URIError) && /Invalid CSS asset filename/.test(err.message),
    );

    // Malformed @font-face rules and missing core role throw descriptive Errors rather than TypeErrors.
    await writeFile(
      join(pub, 'bloxwap-font.css'),
      '@font-face { src: url("fonts/BloxwapSans/variable/BloxwapSans%5Bwght%5D.woff2") format("woff2"); }\n'.repeat(3),
    );
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      (err) => err instanceof Error && !(err instanceof TypeError) && /Malformed @font-face rule/.test(err.message),
    );

    await writeFile(
      join(pub, 'bloxwap-font.css'),
      '@font-face { font-family: "Bloxwap Sans"; src: local("Arial"); }\n'.repeat(3),
    );
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      (err) => err instanceof Error && !(err instanceof TypeError) && /Malformed @font-face rule/.test(err.message),
    );

    const missingPixelCore = [
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/subsets/BloxwapSans%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSansArabic/variable/BloxwapSansArabic%5Bwght%5D.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMono/variable/subsets/BloxwapMono%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMonoJP/variable/BloxwapMonoJP%5Bwght%5D.woff2") format("woff2"); }`,
    ].join('\n');
    await writeFile(join(pub, 'bloxwap-font.css'), missingPixelCore);
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      (err) => err instanceof Error && !(err instanceof TypeError) && /no pixel core faces found/.test(err.message),
    );
    // Stray non-directory files in public/fonts and commented @font-face rules must not break assembly,
    // and pre-relative ./fonts/ URLs must still enforce segment validation.
    await writeFile(join(pub, 'fonts/.DS_Store'), 'junk');
    const withComment = [
      '/* @font-face { font-family: "Bloxwap Sans"; src: url("./fonts/../../../etc/passwd"); } */',
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSans/variable/subsets/BloxwapSans%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Sans"; src: url("fonts/BloxwapSansArabic/variable/BloxwapSansArabic%5Bwght%5D.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMono/variable/subsets/BloxwapMono%5Bwght%5D.latin.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Mono"; src: url("fonts/BloxwapMonoJP/variable/BloxwapMonoJP%5Bwght%5D.woff2") format("woff2"); }`,
      `@font-face { font-family: "Bloxwap Pixel"; src: url("fonts/BloxwapPixel/variable/subsets/BloxwapPixel%5BROND,wght%5D.latin.woff2") format("woff2"); }`,
    ].join('\n');
    await writeFile(join(pub, 'bloxwap-font.css'), withComment);
    const commentedResult = await assemblePackage({ pkg, repo, pub, runFaces: () => {} });
    assert.deepEqual(commentedResult, { faces: 5, families: 5 });

    await writeFile(
      join(pub, 'bloxwap-font.css'),
      '@font-face { font-family: "Bloxwap Sans"; src: url("./fonts/BloxwapSans/bad..escape.woff2") format("woff2"); }\n'.repeat(3),
    );
    await assert.rejects(
      assemblePackage({ pkg, repo, pub, runFaces: () => {} }),
      /Invalid CSS asset filename/,
    );
  });
});

test('runFaces and CLI entrypoint invoke scripts/faces.py directly', async () => {
  await withTempFixture(async ({ repo, pkg, pub }) => {
    const marker = join(pkg, 'faces-ran.txt');
    await writeFile(
      join(pkg, 'scripts/faces.py'),
      `from pathlib import Path\nPath(${JSON.stringify(marker)}).write_text("ok")\n`,
    );

    // Exercise default python3 resolution in runFaces() without overriding system PATH.
    const prevPython = process.env.FONT_PYTHON;
    delete process.env.FONT_PYTHON;
    try {
      runFaces(pkg);
    } finally {
      if (prevPython !== undefined) process.env.FONT_PYTHON = prevPython;
      else delete process.env.FONT_PYTHON;
    }
    assert.equal(await readFile(marker, 'utf8'), 'ok');

    // Exercise CLI execution of build.mjs with explicit FONT_PYTHON.
    await rm(marker);
    const result = spawnSync(process.execPath, [buildScript], {
      encoding: 'utf8',
      env: {
        ...process.env,
        BLOXWAP_NPM_PKG: pkg,
        BLOXWAP_NPM_REPO: repo,
        BLOXWAP_NPM_PUB: pub,
        FONT_PYTHON: process.env.FONT_PYTHON || 'python3',
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /@bloxwap\/font: 5 @font-face rules, 5 families/);
    assert.equal(await readFile(marker, 'utf8'), 'ok');
  });
});

test('CI workflows and scripts contain no unverified curl-pipe-sh execution', async () => {
  const githubDir = fileURLToPath(new URL('../../../.github', import.meta.url));
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const files = [];
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) files.push(...await walk(full));
      else if (entry.isFile()) files.push(full);
    }
    return files;
  };
  const files = await walk(githubDir);
  assert.ok(files.length > 0, 'expected workflow files under .github/');
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    assert.doesNotMatch(content, /\bcurl\b[^\n|]*\|\s*(?:ba)?sh\b/, `unverified curl | sh in ${file}`);
  }
});
