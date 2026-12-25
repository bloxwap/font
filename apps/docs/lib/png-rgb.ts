import { deflateSync, inflateSync } from 'node:zlib';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

const MAX_PNG_DIM = 16384;
const MAX_PNG_PIXELS = 16_777_216;
const PRESERVE_CHUNKS = new Set(['iCCP', 'sRGB', 'gAMA', 'cHRM', 'tRNS']);

/**
 * Losslessly recompress an opaque 8-bit RGBA PNG into 24-bit RGB (color type 2)
 * using Sub/Up scanline filtering and zlib level 8 compression. Returns the input
 * unchanged if any pixel is non-opaque, the format differs, the PNG is invalid,
 * color-profile chunks are present, or the output isn't smaller.
 */
export function recompressOpaquePngToRgb(png: Buffer): Buffer {
  if (!Buffer.isBuffer(png) || png.length < 33 || !png.subarray(0, 8).equals(PNG_SIG)) return png;

  let width = 0;
  let height = 0;
  let ihdrSeen = false;
  let idatSeen = false;
  let idatEnded = false;
  let iendSeen = false;
  const idats: Buffer[] = [];
  let offset = 8;

  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (length > 0x7fffffff || dataEnd + 4 > png.length) return png;
    const expectedCrc = png.readUInt32BE(dataEnd);
    if (crc32(png.subarray(offset + 4, dataEnd)) !== expectedCrc) return png;
    const data = png.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      if (ihdrSeen || offset !== 8 || length !== 13) return png;
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      const colorType = data[9];
      const compression = data[10];
      const filter = data[11];
      const interlace = data[12];
      if (
        width === 0 || height === 0
        || width > MAX_PNG_DIM || height > MAX_PNG_DIM
        || width * height > MAX_PNG_PIXELS
        || bitDepth !== 8 || colorType !== 6 || compression !== 0 || filter !== 0 || interlace !== 0
      ) {
        return png;
      }
      ihdrSeen = true;
    } else if (type === 'IDAT') {
      if (!ihdrSeen || idatEnded) return png;
      idatSeen = true;
      idats.push(data);
    } else if (type === 'IEND') {
      if (!ihdrSeen || length !== 0 || dataEnd + 4 !== png.length) return png;
      iendSeen = true;
      break;
    } else {
      if (!ihdrSeen || PRESERVE_CHUNKS.has(type)) return png;
      if (idatSeen) idatEnded = true;
    }
    offset = dataEnd + 4;
  }

  if (!ihdrSeen || !iendSeen || !idats.length) return png;

  const rgbaStride = width * 4;
  const expectedRaw = height * (1 + rgbaStride);
  if (!Number.isSafeInteger(expectedRaw) || expectedRaw <= 0) return png;

  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idats), { maxOutputLength: expectedRaw });
  } catch {
    return png;
  }
  if (raw.length !== expectedRaw) return png;

  // Unfilter RGBA scanlines and simultaneously verify 100% opacity while packing 24-bit RGB.
  const rgbStride = width * 3;
  const rgb = Buffer.allocUnsafe(height * rgbStride);
  const prevRgba = Buffer.alloc(rgbaStride);
  const currRgba = Buffer.allocUnsafe(rgbaStride);

  for (let y = 0; y < height; y++) {
    const srcOff = y * (1 + rgbaStride) + 1;
    const filterType = raw[srcOff - 1]!;
    if (filterType === 0) {
      raw.copy(currRgba, 0, srcOff, srcOff + rgbaStride);
    } else if (filterType === 1) {
      currRgba[0] = raw[srcOff]!;
      currRgba[1] = raw[srcOff + 1]!;
      currRgba[2] = raw[srcOff + 2]!;
      currRgba[3] = raw[srcOff + 3]!;
      for (let x = 4; x < rgbaStride; x++) currRgba[x] = (raw[srcOff + x]! + currRgba[x - 4]!) & 0xff;
    } else if (filterType === 2) {
      for (let x = 0; x < rgbaStride; x++) currRgba[x] = (raw[srcOff + x]! + prevRgba[x]!) & 0xff;
    } else if (filterType === 3) {
      for (let x = 0; x < rgbaStride; x++) {
        const a = x >= 4 ? currRgba[x - 4]! : 0;
        currRgba[x] = (raw[srcOff + x]! + ((a + prevRgba[x]!) >>> 1)) & 0xff;
      }
    } else if (filterType === 4) {
      for (let x = 0; x < rgbaStride; x++) {
        const a = x >= 4 ? currRgba[x - 4]! : 0;
        const b = prevRgba[x]!;
        const c = x >= 4 ? prevRgba[x - 4]! : 0;
        currRgba[x] = (raw[srcOff + x]! + paeth(a, b, c)) & 0xff;
      }
    } else {
      return png;
    }
    const rgbOff = y * rgbStride;
    for (let px = 0, s = 0, d = rgbOff; px < width; px++, s += 4, d += 3) {
      if (currRgba[s + 3] !== 255) return png;
      rgb[d] = currRgba[s]!;
      rgb[d + 1] = currRgba[s + 1]!;
      rgb[d + 2] = currRgba[s + 2]!;
    }
    currRgba.copy(prevRgba);
  }

  // Fast PNG filtering: Sub on row 0, Up on subsequent rows (branch-free inner loop so
  // static export of all 24 OG cards stays well under Next.js's page generation timeout),
  // compressed with zlib level 8 for ~25% lossless size reduction on opaque RGBA cards.
  const filtered = Buffer.allocUnsafe(height * (1 + rgbStride));
  filtered[0] = 1; // Sub for row 0
  for (let x = 0; x < 3 && x < rgbStride; x++) filtered[1 + x] = rgb[x]!;
  for (let x = 3; x < rgbStride; x++) filtered[1 + x] = (rgb[x]! - rgb[x - 3]!) & 0xff;
  for (let y = 1; y < height; y++) {
    const rowOff = y * rgbStride;
    const prevOff = rowOff - rgbStride;
    const dstOff = y * (1 + rgbStride);
    filtered[dstOff] = 2; // Up
    for (let x = 0; x < rgbStride; x++) {
      filtered[dstOff + 1 + x] = (rgb[rowOff + x]! - rgb[prevOff + x]!) & 0xff;
    }
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filter
  ihdr[12] = 0; // non-interlaced

  const idat = deflateSync(filtered, { level: 8 });
  const out = Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return out.length < png.length ? out : png;
}
