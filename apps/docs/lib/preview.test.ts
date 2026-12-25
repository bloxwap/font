import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveStaticFile } from '../scripts/preview';

test('resolveStaticFile enforces realpath containment against path traversal and symlink escapes', async () => {
  const base = await mkdtemp(join(tmpdir(), 'bloxwap-preview-test-'));
  try {
    const outDir = join(base, 'out');
    const outsideFile = join(base, 'secret.txt');
    await mkdir(join(outDir, 'docs'), { recursive: true });
    await mkdir(join(outDir, 'dir-index', 'index.html'), { recursive: true });
    await writeFile(join(outDir, 'index.html'), '<html>home</html>');
    await writeFile(join(outDir, 'docs', 'index.html'), '<html>docs</html>');
    await writeFile(outsideFile, 'secret');
    await symlink(outsideFile, join(outDir, 'escape.txt'));

    const realRoot = await realpath(outDir);

    assert.deepEqual(await resolveStaticFile(realRoot, '/', '/font'), { redirect: '/font/' });
    assert.deepEqual(await resolveStaticFile(realRoot, '/', '/font/'), { redirect: '/font/' });
    assert.deepEqual(await resolveStaticFile(realRoot, '/font/', '/font'), { file: join(realRoot, 'index.html') });
    assert.deepEqual(await resolveStaticFile(realRoot, '/font/', '/font/'), { file: join(realRoot, 'index.html') });
    assert.deepEqual(await resolveStaticFile(realRoot, '/', '/'), { file: join(realRoot, 'index.html') });
    assert.deepEqual(await resolveStaticFile(realRoot, '/font/docs/', '/font'), { file: join(realRoot, 'docs', 'index.html') });

    await assert.rejects(resolveStaticFile(realRoot, '/font/..%2Fsecret.txt', '/font'), /Not found/);
    await assert.rejects(resolveStaticFile(realRoot, '/font/escape.txt', '/font'), /Not found/);
    await assert.rejects(resolveStaticFile(realRoot, '/other/', '/font'), /Not found/);
    await assert.rejects(resolveStaticFile(realRoot, '/font/%00', ''), /Not found/);
    await assert.rejects(resolveStaticFile(realRoot, '/font/%GG', ''), /Not found/);
    await assert.rejects(resolveStaticFile(realRoot, 'http://[::1', ''), /Not found/);
    await assert.rejects(resolveStaticFile(realRoot, '/dir-index/', ''), /Not found/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
