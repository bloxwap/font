import { FONT_VERSION } from './font-version';
/** Reject malformed generated artifacts before they enter component state. */
export function validateData(path: string, value: unknown): unknown {
  if (typeof path !== 'string') throw new Error('Invalid data path');
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const nonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  const optStr = (v: unknown): boolean => v === undefined || typeof v === 'string';
  const denseEvery = (v: unknown, pred: (item: unknown) => boolean): boolean => {
    if (!Array.isArray(v)) return false;
    for (let i = 0; i < v.length; i++) {
      if (!(i in v) || !pred(v[i])) return false;
    }
    return true;
  };
  const scalar = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0x10ffff && !(v >= 0xd800 && v <= 0xdfff);
  const safeWebPath = (v: unknown) =>
    typeof v === 'string' && v.length > 0 && !v.startsWith('/') && !v.includes('\\') && !v.includes(':') && !v.includes('\0')
    && !v.split('/').some((seg) => seg === '' || seg === '.' || seg === '..');
  if (!object(value) || value.assetVersion !== FONT_VERSION) throw new Error(`Invalid data: ${path}`);
  const fileName = path.split('/').pop() ?? '';
  if (fileName.endsWith('.glyphs.json')) {
    const validVariant = (v: unknown) => object(v) && scalar(v.u) && optStr(v.d) && optStr(v.c) && optStr(v.s);
    const validExtra = (e: unknown) =>
      typeof e === 'string' || (
        object(e) && optStr(e.d) && optStr(e.t) && optStr(e.f)
        && (e.alt === undefined || denseEvery(e.alt, scalar))
        && (e.v === undefined || denseEvery(e.v, validVariant))
      );
    if (value.id !== fileName.replace(/\.glyphs\.json$/, '')) throw new Error(`Invalid glyph data: ${path}`);
    if (value.rows !== undefined && value.glyphs !== undefined) throw new Error(`Invalid glyph data: ${path}`);
    if (Array.isArray(value.rows)) {
      if (
        !denseEvery(value.categories, (c) => typeof c === 'string')
        || !denseEvery(value.scripts, (s) => typeof s === 'string')
        || !denseEvery(value.rows, (r) =>
          Array.isArray(r) && (r.length === 5 || r.length === 6)
          && typeof r[0] === 'string'
          && (r[1] === null || scalar(r[1]))
          && nonNegInt(r[2]) && r[2] < (value.categories as unknown[]).length
          && nonNegInt(r[3]) && r[3] < (value.scripts as unknown[]).length
          && finite(r[4])
          && (r.length === 5 || validExtra(r[5])))
      ) throw new Error(`Invalid glyph data: ${path}`);
    } else if (
      !denseEvery(value.glyphs, (g) =>
        object(g) && typeof g.n === 'string' && typeof g.c === 'string' && typeof g.s === 'string'
        && finite(g.a) && (g.u === null || scalar(g.u)) && optStr(g.d) && optStr(g.t) && optStr(g.f)
        && (g.alt === undefined || denseEvery(g.alt, scalar))
        && (g.v === undefined || denseEvery(g.v, validVariant)))
    ) throw new Error(`Invalid glyph data: ${path}`);
  } else if (fileName === 'languages.json') {
    const famCount = value.families === undefined ? null : (denseEvery(value.families, (f) => typeof f === 'string') ? (value.families as unknown[]).length : -1);
    const validFamRef = (v: unknown) =>
      famCount === null ? optStr(v) : (v === undefined || (nonNegInt(v) && v < famCount));
    const validFamList = (v: unknown) =>
      v === undefined || (famCount === null
        ? denseEvery(v, (f) => typeof f === 'string')
        : denseEvery(v, (f) => nonNegInt(f) && f < famCount));
    if (
      famCount === -1
      || (value.count !== undefined && !nonNegInt(value.count))
      || !denseEvery(value.scripts, (s) =>
        object(s) && typeof s.script === 'string'
        && (s.count === undefined || nonNegInt(s.count))
        && denseEvery(s.languages, (l) =>
          object(l) && typeof l.iso === 'string' && typeof l.name === 'string'
          && optStr(l.autonym) && optStr(l.alphabet) && optStr(l.sample)
          && (l.speakers === undefined || (finite(l.speakers) && l.speakers >= 0))
          && validFamRef(l.family) && validFamList(l.families)))
    ) throw new Error(`Invalid languages: ${path}`);
  } else if (fileName !== 'index.json') {
    if (
      !fileName.endsWith('.json')
      || value.id !== fileName.replace(/\.json$/, '')
      || !Array.isArray(value.axes) || !Array.isArray(value.features)
      || !object(value.files) || !Array.isArray(value.files.web)
      || !object(value.metrics) || !finite(value.metrics.upm) || value.metrics.upm <= 0
      || !object(value.languages)
    ) throw new Error(`Invalid family: ${path}`);
    if (
      typeof value.cssFamily !== 'string'
      || !denseEvery(value.categories, (c) => object(c) && typeof c.name === 'string' && nonNegInt(c.count))
      || !denseEvery(value.axes, (a) => object(a) && typeof a.tag === 'string' && finite(a.min) && finite(a.max) && finite(a.default) && a.min <= a.default && a.default <= a.max)
      || !denseEvery(value.features, (f) => object(f) && typeof f.tag === 'string' && typeof f.name === 'string' && typeof f.chars === 'string' && denseEvery(f.sequences, (t) => typeof t === 'string'))
      || !denseEvery(value.instances, (i) => object(i) && typeof i.name === 'string' && object(i.coords) && Object.values(i.coords).every(finite))
      || !denseEvery(value.locl, (l) => object(l) && typeof l.lang === 'string')
      || !finite(value.metrics.ascender) || !finite(value.metrics.descender)
      || !object(value.counts) || !Object.values(value.counts).every((n) => finite(n) && n >= 0)
      || !object(value.coverage)
      || !denseEvery(value.coverage.blocks, (b) => object(b) && typeof b.name === 'string' && finite(b.count)
        && (b.assigned === undefined || nonNegInt(b.assigned))
        && (b.start === undefined || nonNegInt(b.start))
        && (b.end === undefined || nonNegInt(b.end)))
      || !denseEvery(value.coverage.scripts, (s) => object(s) && typeof s.script === 'string' && finite(s.count))
      || !denseEvery(value.files.web, (w) => object(w) && safeWebPath(w.path) && typeof w.name === 'string' && finite(w.bytes))
      || !object(value.files.formats)
      || !Object.values(value.files.formats).every((g) => object(g) && nonNegInt(g.count) && nonNegInt(g.bytes))
      || (value.files.zip !== undefined && value.files.zip !== null
        && (!object(value.files.zip) || !safeWebPath(value.files.zip.path) || !nonNegInt(value.files.zip.bytes)))
    ) throw new Error(`Invalid family fields: ${path}`);
    if (
      !finite(value.languages.count) || value.languages.count < 0
      || !denseEvery(value.languages.scripts, (s) => object(s) && typeof s.script === 'string' && finite(s.count) && s.count >= 0)
    ) throw new Error(`Invalid languages: ${path}`);
  } else if (
    !denseEvery(value.catalog, (c) => object(c) && typeof c.id === 'string' && (c.packs === undefined || denseEvery(c.packs, (p) => typeof p === 'string')))
    || !denseEvery(value.families, (f) => object(f) && typeof f.id === 'string')
    || (value.zip !== undefined && value.zip !== null && (!object(value.zip) || !safeWebPath(value.zip.path) || !nonNegInt(value.zip.bytes)))
  ) throw new Error('Invalid index');
  return value;
}
