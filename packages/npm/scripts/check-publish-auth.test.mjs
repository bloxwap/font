import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptUrl = new URL('check-publish-auth.mjs', import.meta.url);
const { checkPublishAuth } = await import(scriptUrl.href);

async function withRegistry(responses, tokenField = 'NODE_AUTH_TOKEN') {
  const previous = { fetch: globalThis.fetch, nodeToken: process.env.NODE_AUTH_TOKEN, npmToken: process.env.NPM_TOKEN };
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, authorization: options.headers.Authorization });
    return responses.shift();
  };
  process.env.NODE_AUTH_TOKEN = tokenField === 'NODE_AUTH_TOKEN' ? 'registry-secret' : '';
  process.env.NPM_TOKEN = tokenField === 'NPM_TOKEN' ? 'registry-secret' : '';
  try {
    await checkPublishAuth();
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.nodeToken === undefined) delete process.env.NODE_AUTH_TOKEN;
    else process.env.NODE_AUTH_TOKEN = previous.nodeToken;
    if (previous.npmToken === undefined) delete process.env.NPM_TOKEN;
    else process.env.NPM_TOKEN = previous.npmToken;
  }
  return requests;
}

const jsonResponse = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });

test('check-publish-auth fails closed without a token and does not print secrets', () => {
  const script = fileURLToPath(new URL('check-publish-auth.mjs', import.meta.url));
  const env = { ...process.env, NODE_AUTH_TOKEN: '', NPM_TOKEN: '', ACTIONS_ID_TOKEN_REQUEST_URL: '', ACTIONS_ID_TOKEN_REQUEST_TOKEN: '' };
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8', env });
  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}\n${result.stderr}`, /NPM_TOKEN is missing/);
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /npm_[A-Za-z0-9]{8,}/);
});

for (const oidc of ['complete', 'url-only', 'token-only']) {
  test(`check-publish-auth accepts only complete OIDC credentials (${oidc})`, () => {
    const script = fileURLToPath(new URL('check-publish-auth.mjs', import.meta.url));
    const env = {
      ...process.env,
      NODE_AUTH_TOKEN: '',
      NPM_TOKEN: '',
      ACTIONS_ID_TOKEN_REQUEST_URL: oidc === 'token-only' ? '' : 'https://example.invalid/oidc',
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: oidc === 'url-only' ? '' : 'test-oidc-secret',
    };
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8', env });
    const output = `${result.stdout}\n${result.stderr}`;
    if (oidc === 'complete') {
      assert.equal(result.status, 0);
      assert.match(output, /::notice::.*npm trusted publishing/);
    } else {
      assert.notEqual(result.status, 0);
      assert.match(output, /NPM_TOKEN is missing/);
    }
    assert.doesNotMatch(output, /test-oidc-secret/);
  });
}

test('check-publish-auth accepts a token with write access', async () => {
  const requests = await withRegistry([
    jsonResponse({ username: 'bloxwap' }),
    jsonResponse({ bloxwap: 'write' }),
  ]);
  assert.deepEqual(requests.map(request => request.authorization), [
    'Bearer registry-secret',
    'Bearer registry-secret',
  ]);
  assert.match(requests[1].url, /@bloxwap%2ffont\/collaborators$/);
});

test('check-publish-auth accepts every supported write permission and the npm token fallback', async () => {
  for (const permission of ['read-write', true]) {
    await withRegistry([
      jsonResponse({ username: 'bloxwap' }),
      jsonResponse({ bloxwap: permission }),
    ], 'NPM_TOKEN');
  }
});

test('check-publish-auth rejects registry authentication failures', async () => {
  await assert.rejects(
    withRegistry([jsonResponse({}, false, 401)]),
    /npm token authentication failed \(HTTP 401\)/,
  );
});

test('check-publish-auth rejects a missing registry username', async () => {
  await assert.rejects(
    withRegistry([jsonResponse({})]),
    /npm whoami did not return a username/,
  );
});

test('check-publish-auth rejects collaborator lookup failures', async () => {
  await assert.rejects(
    withRegistry([jsonResponse({ username: 'bloxwap' }), jsonResponse({}, false, 403)]),
    /npm collaborator check failed \(HTTP 403\)/,
  );
});

test('check-publish-auth rejects identities without publish permission', async () => {
  await assert.rejects(
    withRegistry([jsonResponse({ username: 'bloxwap' }), jsonResponse({ bloxwap: 'read' })]),
    /npm token for bloxwap cannot publish @bloxwap\/font/,
  );
});

test('check-publish-auth covers missing credentials in the coverage process', async () => {
  const previous = { ...process.env };
  delete process.env.NODE_AUTH_TOKEN;
  delete process.env.NPM_TOKEN;
  delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  delete process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  try {
    await assert.rejects(checkPublishAuth(), /NPM_TOKEN is missing/);
  } finally {
    process.env = previous;
  }
});

test('check-publish-auth covers the OIDC success path in the coverage process', async () => {
  const previous = { ...process.env };
  delete process.env.NODE_AUTH_TOKEN;
  delete process.env.NPM_TOKEN;
  process.env.ACTIONS_ID_TOKEN_REQUEST_URL = 'https://example.invalid/oidc';
  process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN = 'oidc-secret';
  try {
    await checkPublishAuth();
  } finally {
    process.env = previous;
  }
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
