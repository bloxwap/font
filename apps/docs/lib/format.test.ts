import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtBytes, fmtNum, hex, plural } from './format';

test('fmtBytes formats nullish, bytes, kilobytes, and megabytes', () => {
  assert.equal(fmtBytes(null), '');
  assert.equal(fmtBytes(undefined), '');
  assert.equal(fmtBytes(Number.NaN), '');
  assert.equal(fmtBytes(-100), '');
  assert.equal(fmtBytes(Number.NEGATIVE_INFINITY), '');
  assert.equal(fmtBytes(Number.POSITIVE_INFINITY), '');
  assert.equal(fmtBytes(0), '0 B');
  assert.equal(fmtBytes(512), '512 B');
  assert.equal(fmtBytes(1536), '1.5 KB');
  assert.equal(fmtBytes(10240), '10 KB');
  assert.equal(fmtBytes(2 * 1024 * 1024 + 512 * 1024), '2.5 MB');
});

test('fmtNum, hex, and plural format values consistently', () => {
  assert.equal(fmtNum(19387), '19,387');
  assert.equal(hex(0x61), 'U+0061');
  assert.equal(hex(0x1f600), 'U+1F600');
  assert.equal(hex(-1), '');
  assert.equal(hex(1.5), '');
  assert.equal(hex(Number.NaN), '');
  assert.equal(hex(0x110000), '');
  assert.equal(plural(1, 'family', 'families'), '1 family');
  assert.equal(plural(17, 'family', 'families'), '17 families');
  assert.equal(plural(0, 'glyph'), '0 glyphs');
  assert.equal(plural(1, 'glyph'), '1 glyph');
});
