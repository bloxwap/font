'use client';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { LiveNumber } from '@/components/ui/live-number';
import { Search } from 'lucide-react';
import { Button } from '@bloxwap/hig/react/button';
import { Spinner } from '@bloxwap/hig/react/status';
import { FamilyPicker, Range } from '@/components/ui/controls';
import { copyText, toast } from '@/components/ui/toast';
import { fontStack, instanceName } from '@/lib/families';
import { fmtNum, hex } from '@/lib/format';
import { glyphKey, glyphLabel, glyphText, glyphVariants } from '@/lib/glyph-text';
import { loadGlyphs, sendToTester, useAsync } from '@/lib/client-data';
import type { GlyphFamily, Glyph } from '@/lib/types';

/** Cells rendered per page; CJK fonts have tens of thousands of glyphs, so the grid grows on demand. */
const PAGE = 480;

interface IndexedGlyph {
  g: Glyph;
  key: string;
  ch: string;
  label?: string;
  preview?: string | null;
  base?: string;
  nameLower?: string;
  descLower?: string;
}

function preview(g: Glyph): string | null {
  if (g.u != null) {
    if (g.c === 'Spaces & controls') return null;
    const ch = String.fromCodePoint(g.u);
    return g.c === 'Marks' ? ` ${ch}` : ch;
  }
  if (g.t) return g.c === 'Marks' ? ` ${g.t}` : g.t;
  return null;
}

function indexGlyph(g: Glyph): IndexedGlyph {
  return {
    g,
    key: glyphKey(g),
    ch: g.u != null ? String.fromCodePoint(g.u) : g.t ?? '',
  };
}

interface CompiledQuery {
  q: string;
  ql: string;
  isSingle: boolean;
  dotPrefix: string;
  hexCp: number | null;
  decCp: number | null;
}

function compileQuery(q: string): CompiledQuery | null {
  if (!q) return null;
  const ql = q.toLowerCase();
  const isSingle = [...q].length === 1;
  const m = !isSingle ? ql.match(/^(?:u\+|0x|\\u)?([0-9a-f]{2,6})$/) : null;
  return {
    q,
    ql,
    isSingle,
    dotPrefix: `${q}.`,
    hexCp: m ? parseInt(m[1]!, 16) : null,
    decCp: !isSingle && /^\d+$/.test(q) ? parseInt(q, 10) : null,
  };
}

function matches(item: IndexedGlyph, cq: CompiledQuery): boolean {
  if (cq.isSingle) {
    // a single character: that character, its accented forms, and alternates of it
    if (item.ch === cq.q || item.g.n === cq.q || item.g.n.startsWith(cq.dotPrefix)) return true;
    item.base ??= item.ch ? item.ch.normalize('NFD')[0] ?? '' : '';
    return item.base === cq.q;
  }
  item.nameLower ??= item.g.n.toLowerCase();
  if (item.nameLower.includes(cq.ql)) return true;
  if (item.g.d) {
    item.descLower ??= item.g.d.toLowerCase();
    if (item.descLower.includes(cq.ql)) return true;
  }
  if (item.g.u != null) {
    if (cq.hexCp !== null && cq.hexCp === item.g.u) return true;
    if (cq.decCp !== null && cq.decCp === item.g.u) return true;
  }
  return !!item.g.t && item.g.t === cq.q;
}

/** Memoized grid so dragging the Weight slider never re-renders hundreds/thousands of glyph buttons. */
const GlyphGrid = memo(function GlyphGrid({
  gridRef, sentinelRef, familyId, familyName, stack, pixel, empty, list, limit, selIndex, hasSelected,
  onKeyDown, onPick, onShowMore,
}: {
  gridRef: RefObject<HTMLDivElement | null>;
  sentinelRef: RefObject<HTMLDivElement | null>;
  familyId: string;
  familyName: string;
  stack: string;
  pixel: boolean;
  empty: ReactNode;
  list: IndexedGlyph[];
  limit: number;
  selIndex: number;
  hasSelected: boolean;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onPick: (index: number, g: Glyph) => void;
  onShowMore: () => void;
}) {
  return <div className="g-grid-wrap">
    <div ref={gridRef} className="g-grid" role="listbox" aria-label={`${familyName} glyphs`} tabIndex={0} onKeyDown={onKeyDown}
      aria-activedescendant={hasSelected ? `glyph-${familyId}-${selIndex}` : undefined}
      style={{ fontFamily: stack, fontWeight: 'var(--g-wght, 400)' as unknown as number, fontVariationSettings: pixel ? '"ROND" 50' : undefined }}>
      {empty ? <div className="g-empty">{empty}</div> : list.slice(0, limit).map((item, i) => {
        const { g, key } = item;
        const label = item.label ??= glyphLabel(g);
        const p = item.preview === undefined ? (item.preview = preview(g)) : item.preview;
        return <button key={key} id={`glyph-${familyId}-${i}`} type="button" className="g-cell" role="option" tabIndex={-1}
          aria-selected={i === selIndex} data-i={i} title={label} aria-label={label}
          style={g.f ? { fontFeatureSettings: `"${g.f}" 1` } : undefined}
          onClick={() => onPick(i, g)}>
          {p != null ? p : <span className="gn">{g.n}</span>}
          {g.f && <i className="feat-dot" aria-hidden="true" />}
        </button>;
      })}
      {!empty && list.length > limit && <div ref={sentinelRef} aria-hidden="true" />}
    </div>
    {!empty && list.length > limit && <div className="g-more">
      <Button intent="secondary" className="btn btn--sm" onClick={onShowMore}>Show more ({fmtNum(list.length - limit)} left)</Button>
    </div>}
  </div>;
});

/** Search, filter and inspect every glyph in a family, with metric guides drawn from the font's own metrics. */
export function GlyphBrowser({ families, initial = 'sans', eyebrow = '05 — Glyphs' }: { families: GlyphFamily[]; initial?: string; eyebrow?: string | null }) {
  const byId = useMemo(() => new Map(families.map((f) => [f.id, f])), [families]);
  const [familyId, setFamilyId] = useState(byId.has(initial) ? initial : families[0]?.id ?? 'sans');
  const meta = byId.get(familyId);
  const glyphs = useAsync(() => loadGlyphs(familyId), familyId);
  const indexed = useMemo(() => glyphVariants(glyphs ?? []).map(indexGlyph), [glyphs]);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [category, setCategory] = useState('');
  const [script, setScript] = useState('');
  const [wght, setWght] = useState(400);
  const [limit, setLimit] = useState(PAGE);
  const [selKey, setSelKey] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => { const t = window.setTimeout(() => setDebounced(query.trim()), 120); return () => window.clearTimeout(t); }, [query]);
  const filterKey = JSON.stringify([familyId, debounced, category, script]);
  const [previousFilterKey, setPreviousFilterKey] = useState(filterKey);
  if (previousFilterKey !== filterKey) {
    setPreviousFilterKey(filterKey);
    setLimit(PAGE);
    setSelKey(null);
  }

  // Update grid weight via CSS custom property so scrubbing the slider never re-renders the grid.
  useEffect(() => {
    gridRef.current?.style.setProperty('--g-wght', String(wght));
  }, [wght]);

  const { categories, scripts } = useMemo(() => {
    const catCounts = new Map<string, number>();
    const scriptCounts = new Map<string, number>();
    for (const item of indexed) {
      catCounts.set(item.g.c, (catCounts.get(item.g.c) ?? 0) + 1);
      scriptCounts.set(item.g.s, (scriptCounts.get(item.g.s) ?? 0) + 1);
    }
    return {
      categories: [...catCounts.entries()].sort((a, b) => b[1] - a[1]),
      scripts: [...scriptCounts.entries()].sort((a, b) => b[1] - a[1]),
    };
  }, [indexed]);
  if (category && !categories.some(([c]) => c === category)) setCategory('');
  if (script && !scripts.some(([s]) => s === script)) setScript('');

  const list = useMemo(() => {
    const cq = compileQuery(debounced);
    if (!category && !script && !cq) return indexed;
    return indexed.filter((item) => (!category || item.g.c === category) && (!script || item.g.s === script) && (!cq || matches(item, cq)));
  }, [indexed, category, script, debounced]);
  const selIndex = useMemo(() => {
    const i = selKey ? list.findIndex((item) => item.key === selKey) : -1;
    return i >= 0 ? i : Math.max(0, list.findIndex((item) => item.g.u != null && /Lowercase|Uppercase|Letters|Hangul|Ideographs/.test(item.g.c)));
  }, [list, selKey]);
  const selected = list[selIndex]?.g;
  const stack = fontStack(meta?.name ?? 'Bloxwap Sans', meta?.style ?? 'sans');
  const wa = meta?.axes.find((a) => a.tag === 'wght');
  const pixel = !!meta?.axes.some((a) => a.tag === 'ROND');
  const hasMore = list.length > limit;

  // Grow the grid when its last row scrolls into view.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const io = new IntersectionObserver(([entry]) => { if (entry!.isIntersecting) setLimit((l) => l + PAGE); }, { root: gridRef.current, rootMargin: '200px' });
    io.observe(sentinel);
    return () => io.disconnect();
  }, [list, hasMore]);

  const copy = useCallback(async (g: Glyph | undefined) => {
    if (!g) return;
    const text = glyphText(g);
    if (!text) { toast('This glyph has no character to copy'); return; }
    toast(await copyText(text) ? `Copied “${text}” ${g.u != null ? hex(g.u) : ''}` : 'Copy failed');
  }, []);

  const select = useCallback((i: number, scroll = true) => {
    const item = list[i];
    if (!item) return;
    setSelKey(item.key);
    setLimit((l) => (i >= l ? Math.ceil((i + 1) / PAGE) * PAGE : l));
    if (scroll) requestAnimationFrame(() => gridRef.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' }));
  }, [list, setSelKey, setLimit]);

  const onPick = useCallback((i: number, g: Glyph) => {
    select(i, false);
    void copy(g);
  }, [select, copy]);

  const onShowMore = useCallback(() => setLimit((l) => l + PAGE * 4), [setLimit]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (!list.length) return;
    const grid = gridRef.current!;
    const first = grid.querySelector<HTMLElement>('.g-cell');
    const cols = Math.max(1, Math.round(grid.clientWidth / (first?.offsetWidth || 64)));
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, Home: -1e9, End: 1e9 };
    const step = Object.hasOwn(steps, event.key) ? steps[event.key] : undefined;
    if (step !== undefined) { event.preventDefault(); select(Math.min(list.length - 1, Math.max(0, selIndex + step))); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); void copy(selected); }
  }, [list.length, selIndex, select, copy, selected]);

  const empty = useMemo(() => (
    glyphs === undefined ? <Spinner label="Loading glyphs" />
      : glyphs === null ? `Glyph data for ${meta?.name ?? 'this family'} isn’t available yet. It appears here automatically once the font is built.`
        : !list.length ? 'No glyphs match.' : null
  ), [glyphs, meta?.name, list.length]);

  return <>
    <header className="sec-head sec-head-row">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2 id={eyebrow ? 'glyphs-title' : undefined}>{meta ? <LiveNumber value={meta.glyphCount} locales="en-US" /> : 'All'} glyphs</h2>
      </div>
      <FamilyPicker label="Glyph browser typeface" families={families} value={familyId} onChange={(id) => { setFamilyId(id); setSelKey(null); }} />
    </header>
    <div className="g-toolbar">
      <label className="search-field"><span className="hig-sr-only">Search glyphs</span>
        <Search aria-hidden="true" />
        <input type="search" disabled={glyphs === undefined} aria-busy={glyphs === undefined} value={query} onChange={(e) => { setQuery(e.target.value); setSelKey(null); }} placeholder="Search: a, Aacute, U+00E9, 233" autoComplete="off" />
      </label>
      <label className="sel"><span className="hig-sr-only">Category</span>
        <select disabled={glyphs === undefined} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map(([c, n]) => <option key={c} value={c}>{c} ({fmtNum(n)})</option>)}
        </select>
      </label>
      <label className="sel"><span className="hig-sr-only">Script</span>
        <select disabled={glyphs === undefined} value={script} onChange={(e) => setScript(e.target.value)}>
          <option value="">All scripts</option>
          {scripts.map(([s, n]) => <option key={s} value={s}>{s} ({fmtNum(n)})</option>)}
        </select>
      </label>
    </div>
    <div className="glyphs">
      <GlyphGrid gridRef={gridRef} sentinelRef={sentinelRef} familyId={familyId} familyName={meta?.name ?? ''}
        stack={stack} pixel={pixel} empty={empty} list={list} limit={limit} selIndex={selIndex} hasSelected={!!selected}
        onKeyDown={onKeyDown} onPick={onPick} onShowMore={onShowMore} />
      <Inspector meta={meta} glyph={empty ? undefined : selected} wght={wght} stack={stack} pixel={pixel} onCopy={() => void copy(selected)}
        onTry={() => {
          if (!selected) return;
          const ch = glyphText(selected);
          if (!ch) return;
          const upper = ch.toUpperCase() !== ch ? ` ${ch.toUpperCase()}` : '';
          sendToTester({ family: familyId, text: `${ch}${ch}${ch}${upper}`, feature: selected.f });
        }}
        weightControl={<Range label="Weight" min={wa?.min ?? 100} max={wa?.max ?? 900} value={wght} onChange={setWght}
          note={instanceName(meta?.instances, wght)} />} />
    </div>
  </>;
}

function Inspector({ meta, glyph, wght, stack, pixel, onCopy, onTry, weightControl }: {
  meta: GlyphFamily | undefined; glyph: Glyph | undefined; wght: number; stack: string; pixel: boolean;
  onCopy: () => void; onTry: () => void; weightControl: ReactNode;
}) {
  const glyphRef = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(180);
  const p = glyph ? preview(glyph) : null;
  const hasPreview = p != null;
  // The guides are positioned from the font's metrics at the rendered size (180px desktop, 130px narrow).
  useLayoutEffect(() => {
    if (!hasPreview) return;
    const measure = () => { if (glyphRef.current) setSize(parseFloat(getComputedStyle(glyphRef.current).fontSize) || 180); };
    measure();
    const mq = window.matchMedia('(max-width: 900px)');
    mq.addEventListener('change', measure);
    return () => mq.removeEventListener('change', measure);
  }, [hasPreview]);
  const m = meta?.metrics;
  const guides: [string, number][] = [];
  if (m && p != null) {
    if (m.capHeight != null) guides.push(['cap', m.capHeight]);
    if (m.xHeight != null) guides.push(['x-height', m.xHeight]);
    guides.push(['baseline', 0]);
    if (m.descender) guides.push(['descender', Math.max(m.descender, -0.25 * m.upm)]);
  }
  const y = (v: number) => (m ? ((m.ascender - v) / m.upm) * size : 0);
  const lineHeight = m ? (m.ascender - m.descender) / m.upm : 1.2;
  const unicode = glyph ? (glyph.u != null ? hex(glyph.u) : glyph.f ? `via ${glyph.f}` : '—') : '—';
  return <aside className="g-inspect card" aria-label="Glyph details">
    <button type="button" className="gi-stage" title="Click to copy" onClick={onCopy} disabled={!glyph || !glyphText(glyph)} aria-label={glyph ? `Copy ${glyphLabel(glyph)}` : 'No glyph selected'}>
      <span className="gi-box">
        <span className="gi-lines" aria-hidden="true">{guides.map(([name, v]) => <span key={name} className={`gi-line${name === 'baseline' ? ' base' : ''}`} style={{ top: `${y(v).toFixed(1)}px` }}><span>{name}</span></span>)}</span>
        <span ref={glyphRef} className={`gi-glyph${p == null ? ' no-preview' : ''}`}
          style={{ fontFamily: p == null ? undefined : stack, fontWeight: wght, fontVariationSettings: pixel ? '"ROND" 50' : 'normal', fontFeatureSettings: glyph?.f ? `"${glyph.f}" 1` : 'normal', lineHeight: p == null ? undefined : lineHeight }}>
          {glyph ? (p ?? (glyph.c === 'Spaces & controls' ? `${glyph.n} (invisible)` : `${glyph.n}\nnot directly accessible`)) : ''}
        </span>
      </span>
    </button>
    <div className="gi-meta">
      <h3>{glyph?.n ?? '—'}</h3>
      {glyph?.d && <p>{glyph.d}</p>}
      <dl>
        <div><dt>Unicode</dt><dd>{unicode}</dd></div>
        <div><dt>Category</dt><dd>{glyph?.c ?? '—'}</dd></div>
        <div><dt>Script</dt><dd>{glyph?.s ?? '—'}</dd></div>
        <div><dt>Advance</dt><dd>{glyph ? `${glyph.a} u` : '—'}</dd></div>
      </dl>
      {weightControl}
      <div className="gi-actions">
        <Button intent="secondary" className="btn btn--sm" onClick={onCopy} disabled={!glyph || !glyphText(glyph)}>Copy character</Button>
        <Button intent="secondary" className="btn btn--sm" onClick={onTry} disabled={!glyph || !glyphText(glyph)}>Use in tester</Button>
      </div>
    </div>
  </aside>;
}
