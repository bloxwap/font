import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import { recompressOpaquePngToRgb } from './png-rgb';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeTestRgbaPng(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.allocUnsafe(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, 'ascii');
    data.copy(out, 8);
    let c = 0xffffffff;
    for (let i = 4; i < 8 + data.length; i++) c = crcTable[(c ^ out[i]!) & 0xff]! ^ (c >>> 8);
    out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.allocUnsafe(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const off = y * (1 + width * 4);
    raw[off] = 0; // None filter
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw[off + 1 + x * 4] = r;
      raw[off + 1 + x * 4 + 1] = g;
      raw[off + 1 + x * 4 + 2] = b;
      raw[off + 1 + x * 4 + 3] = a;
    }
  }
  return Buffer.concat([
    PNG_SIG,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('recompressOpaquePngToRgb converts opaque RGBA PNG to smaller RGB PNG losslessly', () => {
  const w = 64;
  const h = 32;
  const src = makeTestRgbaPng(w, h, (x, y) => [(x * 4) & 0xff, (y * 8) & 0xff, ((x + y) * 3) & 0xff, 255]);
  const out = recompressOpaquePngToRgb(src);
  assert.ok(out.length < src.length, `expected ${out.length} < ${src.length}`);
  assert.ok(out.subarray(0, 8).equals(PNG_SIG));
  assert.equal(out.readUInt32BE(16), w);
  assert.equal(out.readUInt32BE(20), h);
  assert.equal(out[25], 2); // RGB color type

  // Verify IDAT inflates to valid RGB scanline length.
  const idatLen = out.readUInt32BE(33);
  assert.equal(out.toString('ascii', 37, 41), 'IDAT');
  const inflated = inflateSync(out.subarray(41, 41 + idatLen));
  assert.equal(inflated.length, h * (1 + w * 3));
});

test('recompressOpaquePngToRgb preserves transparent PNGs and invalid buffers untouched', () => {
  const transparent = makeTestRgbaPng(16, 16, (x, y) => [x, y, 0, x === 0 && y === 0 ? 128 : 255]);
  assert.strictEqual(recompressOpaquePngToRgb(transparent), transparent);
  const notPng = Buffer.from('not a png');
  assert.strictEqual(recompressOpaquePngToRgb(notPng), notPng);
  assert.strictEqual(recompressOpaquePngToRgb('not-a-buffer' as unknown as Buffer), 'not-a-buffer' as unknown as Buffer);
});

test('recompressOpaquePngToRgb guards corrupt deflate, zlib bombs, bad CRCs, and color-profile chunks', () => {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.allocUnsafe(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, 'ascii');
    data.copy(out, 8);
    let c = 0xffffffff;
    for (let i = 4; i < 8 + data.length; i++) c = crcTable[(c ^ out[i]!) & 0xff]! ^ (c >>> 8);
    out.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = (w: number, h: number) => {
    const b = Buffer.alloc(13);
    b.writeUInt32BE(w, 0);
    b.writeUInt32BE(h, 4);
    b[8] = 8;
    b[9] = 6;
    return chunk('IHDR', b);
  };
  const iend = chunk('IEND', Buffer.alloc(0));

  const emptyIdat = Buffer.concat([PNG_SIG, ihdr(2, 2), chunk('IDAT', Buffer.alloc(0)), iend]);
  assert.strictEqual(recompressOpaquePngToRgb(emptyIdat), emptyIdat);

  const corruptZlib = Buffer.concat([PNG_SIG, ihdr(2, 2), chunk('IDAT', Buffer.from([0x78, 0x9c, 0xff, 0xff])), iend]);
  assert.strictEqual(recompressOpaquePngToRgb(corruptZlib), corruptZlib);

  const zlibBomb = Buffer.concat([PNG_SIG, ihdr(1, 1), chunk('IDAT', deflateSync(Buffer.alloc(2 * 1024 * 1024))), iend]);
  assert.strictEqual(recompressOpaquePngToRgb(zlibBomb), zlibBomb);

  const hugeDims = Buffer.concat([PNG_SIG, ihdr(0x7fffffff, 0x7fffffff), chunk('IDAT', deflateSync(Buffer.alloc(16))), iend]);
  assert.strictEqual(recompressOpaquePngToRgb(hugeDims), hugeDims);

  const badCrc = Buffer.from(makeTestRgbaPng(16, 16, () => [10, 20, 30, 255]));
  badCrc[badCrc.length - 1]! ^= 0xff;
  assert.strictEqual(recompressOpaquePngToRgb(badCrc), badCrc);

  const duplicateIhdr = Buffer.concat([PNG_SIG, ihdr(4, 4), ihdr(4, 4), chunk('IDAT', deflateSync(Buffer.alloc(4 * 17, 255))), iend]);
  assert.strictEqual(recompressOpaquePngToRgb(duplicateIhdr), duplicateIhdr);

  const missingIend = Buffer.concat([PNG_SIG, ihdr(4, 4), chunk('IDAT', deflateSync(Buffer.alloc(4 * 17, 255)))]);
  assert.strictEqual(recompressOpaquePngToRgb(missingIend), missingIend);

  const withSrgb = Buffer.concat([PNG_SIG, ihdr(16, 16), chunk('sRGB', Buffer.from([0])), chunk('IDAT', deflateSync(Buffer.alloc(16 * 65, 255))), iend]);
  assert.strictEqual(recompressOpaquePngToRgb(withSrgb), withSrgb);
});
