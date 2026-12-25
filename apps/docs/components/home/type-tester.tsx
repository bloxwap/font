'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';
import { FamilyPicker, Range, Segmented, Switch } from '@/components/ui/controls';
import { CopyTextButton } from '@/components/ui/copy-text-button';
import { toast } from '@/components/ui/toast';
import { familyLanguage, fontStack, instanceName, weightLadder } from '@/lib/families';
import { DEFAULT_ON, enableKnownFeature, featureRank } from '@/lib/features';
import { loadFamily, loadGlyphs, useAsync, TESTER_EVENT, type TesterRequest } from '@/lib/client-data';
import { bwTracking } from '@/lib/tracking';
import type { FeatureSummary, TesterFamily } from '@/lib/types';
import { plainPaste } from '@/lib/plain-paste';

const SAMPLES: Record<string, string> = {
  pangram: 'Fast fox, quiet charts: 0.25 BTC at $67,421.',
  paragraph: 'Bloxwap Sans is a rounded neo-grotesk drawn for screens that never stop moving. Smooth, round curves, open apertures and a tall x-height keep small text crisp, while nine weights and true italics give interfaces a clear hierarchy — from a 10 px timestamp to a 200 px headline.',
  numbers: '$67,421.08  +1.94%\nETH 3,512.44  −0.62%\n1/2 · 3/4 · x² · H₂O · 1st 2nd · 0O',
  code: 'const ok = a !== b && c >= 0 || d <= 1;\nlist.map((x) => x ?? 0) // -> [] :: |> <=>',
};
/** Samples for companion scripts, chosen by the family's coverage. */
const SCRIPT_SAMPLES: Record<string, string> = {
  Hangul: '다람쥐 헌 쳇바퀴에 타고파. 비트코인 67,421달러.',
  Han: '我能吞下玻璃而不伤身体。比特币 67,421 美元。',
  Arabic: 'صِف خَلقَ خَودِ كَمِثلِ الشَمسِ إِذ بَزَغَت — ٦٧٬٤٢١',
  Hebrew: 'שָׁלוֹם עוֹלָם — בְּלוֹקְסְוַאפ 2026',
  Armenian: 'Հայաստան, Երևան — Bloxwap 2026',
  Georgian: 'ქართული ენა — ᲥᲐᲠᲗᲣᲚᲘ — Bloxwap 2026',
};
const FALLBACK_FEATURES = ['liga', 'calt', 'dlig', 'tnum', 'pnum', 'zero', 'case', 'frac', 'sups', 'subs', 'ordn', 'smcp', 'c2sc', 'ss01', 'ss02'];
const WATERFALL = [12, 14, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128];
const LH_FORMAT = { minimumFractionDigits: 2, maximumFractionDigits: 2 } as const;
const LS_FORMAT = { maximumFractionDigits: 3 } as const;
type View = 'text' | 'waterfall' | 'weights';
type Align = 'left' | 'center' | 'right';

const FeatureButtons = memo(function FeatureButtons({
  featureList, features, detailMap, onHover, onToggle,
}: {
  featureList: FeatureSummary[];
  features: Record<string, boolean>;
  detailMap: Map<string, string> | null;
  onHover: () => void;
  onToggle: (tag: string) => void;
}) {
  return <div className="features" role="group" aria-label="OpenType features"
    onPointerOver={onHover} onFocus={onHover}>
    {featureList.map((f) => {
      const label = f.label;
      const affects = detailMap?.get(f.tag) ?? '';
      return <button key={f.tag} type="button" className="feat" aria-pressed={!!features[f.tag]}
        title={`${f.tag} — ${label || f.tag}${affects ? `\nAffects: ${affects}` : ''}`} onClick={() => onToggle(f.tag)}>
        <code>{f.tag}</code><span>{label}</span>
      </button>;
    })}
  </div>;
});

function scriptSample(meta: TesterFamily | undefined): string | null {
  if (!meta?.companion) return null;
  if (meta.id.endsWith('-jp')) return 'あいうえお アイウエオ 日本語';
  const script = meta.scripts.find((s) => Object.hasOwn(SCRIPT_SAMPLES, s));
  return script ? SCRIPT_SAMPLES[script]! : null;
}

function sortedFeatures(meta: TesterFamily | undefined): FeatureSummary[] {
  const list = meta?.features.length ? meta.features : FALLBACK_FEATURES.map((tag) => ({ tag, label: '' }));
  return list.slice().sort((a, b) => featureRank(a.tag) - featureRank(b.tag) || a.tag.localeCompare(b.tag));
}

function initialFeatures(list: FeatureSummary[]): Record<string, boolean> {
  return Object.fromEntries(list.map((f) => [f.tag, DEFAULT_ON.has(f.tag)]));
}

/** Every axis and OpenType feature of every built family, with live CSS output. */
export function TypeTester({ families }: { families: TesterFamily[] }) {
  const byId = useMemo(() => new Map(families.map((f) => [f.id, f])), [families]);
  const [familyId, setFamilyId] = useState(families[0]?.id ?? 'sans');
  const meta = byId.get(familyId);
  // Only hover/focus needs the affected characters and ligature inputs in feature tooltips.
  const [detailFamilyId, setDetailFamilyId] = useState('');
  const details = useAsync(() => detailFamilyId ? loadFamily(detailFamilyId) : Promise.resolve(null), detailFamilyId);
  const [size, setSize] = useState(72);
  const [wght, setWght] = useState(400);
  const [rond, setRond] = useState(0);
  const [italic, setItalic] = useState(false);
  const [lh, setLh] = useState(1.15);
  const [ls, setLs] = useState(0);
  const [align, setAlign] = useState<Align>('left');
  const [sample, setSample] = useState('pangram');
  const [lang, setLang] = useState('');
  const [extraLang, setExtraLang] = useState<string | null>(null);
  const [view, setView] = useState<View>('text');
  const [text, setText] = useState(SAMPLES.pangram!);
  const [pressedWeight, setPressedWeight] = useState<number | null>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const sampleGeneration = useRef(0);

  const featureList = useMemo(() => sortedFeatures(meta), [meta]);
  const [featureState, setFeatureState] = useState<{ familyId: string; values: Record<string, boolean> }>(() => ({
    familyId: families[0]?.id ?? 'sans',
    values: initialFeatures(featureList),
  }));
  const features = featureState.familyId === familyId ? featureState.values : initialFeatures(featureList);

  const wa = meta?.axes.find((a) => a.tag === 'wght');
  const ra = meta?.axes.find((a) => a.tag === 'ROND');

  // Write text into the editable box only when it changes programmatically (typing stays uncontrolled).
  const replaceText = useCallback((next: string) => {
    sampleGeneration.current++;
    setText(next);
    if (textRef.current) textRef.current.innerText = next;
  }, []);

  useEffect(() => { if (window.innerWidth < 600) setSize(44); }, []);

  // Clamp axes and disable italic only for families without an italic face.
  useEffect(() => {
    if (!meta) return;
    if (wa) setWght((w) => Math.min(wa.max, Math.max(wa.min, w)));
    if (ra) setRond((r) => (r < ra.min || r > ra.max ? ra.default : r));
    if (!meta.hasItalic) setItalic(false);
  }, [meta, wa, ra]);

  const applySample = useCallback(async (kind: string, id: string) => {
    const generation = ++sampleGeneration.current;
    setSample(kind);
    const target = byId.get(id);
    if (kind === 'charset') {
      const glyphs = await loadGlyphs(id);
      if (generation !== sampleGeneration.current) return;
      if (!glyphs) { replaceText('ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789 !?&@#$%'); return; }
      const groups = new Map<string, string[]>();
      for (const g of glyphs) {
        if (g.u == null || g.c === 'Marks' || g.c === 'Spaces & controls') continue;
        const list = groups.get(g.c) ?? [];
        if (list.length < 400) list.push(String.fromCodePoint(g.u));
        groups.set(g.c, list);
      }
      replaceText([...groups.values()].map((chars) => chars.join('')).join('\n'));
      return;
    }
    if (kind === 'script') { replaceText(scriptSample(target) ?? SAMPLES.pangram!); return; }
    replaceText(Object.hasOwn(SAMPLES, kind) ? SAMPLES[kind]! : SAMPLES.pangram!);
  }, [byId, replaceText]);

  const chooseFamily = useCallback((id: string) => {
    setFamilyId(id);
    const target = byId.get(id);
    setFeatureState({ familyId: id, values: initialFeatures(sortedFeatures(target)) });
    if (sample === 'charset') void applySample('charset', id);
    else if (target?.companion && scriptSample(target)) void applySample('script', id);
    else if (sample === 'script') void applySample('pangram', id);
  }, [byId, sample, applySample]);

  // Requests from the glyph browser and language list (same page), or ?family=&text=&lang= links.
  const handleRequest = useCallback((request: TesterRequest, scroll: boolean) => {
    sampleGeneration.current++;
    const nextFamily = request.family && byId.has(request.family) ? request.family : null;
    if (nextFamily) setFamilyId(nextFamily);
    if (request.lang !== undefined) { setLang(request.lang); setExtraLang(request.lang || null); }
    if (request.text) { setSample('custom'); replaceText(request.text); }
    setView('text');
    if (nextFamily || request.feature) {
      const tag = request.feature;
      setFeatureState((current) => {
        const targetFamily = nextFamily ?? current.familyId;
        const base = targetFamily === current.familyId
          ? current.values
          : initialFeatures(sortedFeatures(byId.get(targetFamily)));
        return {
          familyId: targetFamily,
          values: tag ? enableKnownFeature(base, tag) : base,
        };
      });
    }
    if (scroll) {
      document.getElementById('tester')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      requestAnimationFrame(() => textRef.current?.focus({ preventScroll: true }));
    }
  }, [byId, replaceText]);

  useEffect(() => {
    const onRequest = (event: Event) => handleRequest((event as CustomEvent<TesterRequest>).detail, true);
    window.addEventListener(TESTER_EVENT, onRequest);
    const params = new URLSearchParams(window.location.search);
    if (params.get('text') || params.get('family')) {
      handleRequest({ family: params.get('family') ?? undefined, text: params.get('text') ?? undefined, lang: params.get('lang') ?? undefined, feature: params.get('feature') ?? undefined }, false);
    }
    return () => window.removeEventListener(TESTER_EVENT, onRequest);
  }, [handleRequest]);

  const toggleFeature = useCallback((tag: string) => {
    setFeatureState((current) => {
      const base = current.familyId === familyId ? current.values : initialFeatures(featureList);
      const next = { ...base, [tag]: !base[tag] };
      // tnum and pnum are mutually exclusive
      if (next[tag] && (tag === 'tnum' || tag === 'pnum')) {
        const other = tag === 'tnum' ? 'pnum' : 'tnum';
        if (Object.hasOwn(next, other)) next[other] = false;
      }
      return { familyId, values: next };
    });
  }, [familyId, featureList]);

  const requestFeatureDetails = useCallback(() => setDetailFamilyId(familyId), [familyId]);

  const detailMap = useMemo(() => {
    if (details?.id !== familyId) return null;
    const map = new Map<string, string>();
    for (const feature of details.features) {
      const affects = [feature.chars, ...feature.sequences].filter(Boolean).join(' ');
      if (affects) map.set(feature.tag, affects);
    }
    return map;
  }, [details, familyId]);

  function reset() {
    setSize(window.innerWidth < 600 ? 44 : 72); setWght(400); setRond(ra?.default ?? 0); setItalic(false);
    setLh(1.15); setLs(0); setAlign('left'); setLang(''); setExtraLang(null); setFeatureState({ familyId, values: initialFeatures(featureList) });
  }

  const featureCss = Object.entries(features).filter(([tag, on]) => on !== DEFAULT_ON.has(tag)).map(([tag, on]) => `"${tag}" ${on ? 1 : 0}`).join(', ');
  const name = meta?.name ?? 'Bloxwap Sans';
  const style = meta?.style ?? 'sans';
  const nativeLanguage = familyLanguage(meta?.id ?? '');
  const language = lang || nativeLanguage;
  const base: CSSProperties = {
    fontFamily: fontStack(name, style), fontStyle: italic ? 'italic' : 'normal',
    fontVariationSettings: ra ? `"ROND" ${rond}` : 'normal', fontFeatureSettings: featureCss || 'normal',
    letterSpacing: `${ls}em`, textAlign: align,
  };
  const textStyle: CSSProperties = { ...base, fontWeight: wght, fontSize: size, lineHeight: lh };
  const firstLine = (text.split('\n')[0] || SAMPLES.pangram)!;
  const dir = 'auto';

  const displayNames = useMemo(() => { try { return new Intl.DisplayNames(['en'], { type: 'language' }); } catch { return null; } }, []);
  const langOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: { value: string; label: string }[] = [];
    for (const code of [...(meta?.languages ?? []), ...(lang ? [lang] : []), ...(extraLang ? [extraLang] : [])]) {
      if (seen.has(code)) continue;
      seen.add(code);
      let label = code;
      try { label = displayNames?.of(code) ?? code; } catch { /* not a BCP 47 code */ }
      out.push({ value: code, label: `${label} (${code})` });
    }
    return out;
  }, [meta, lang, extraLang, displayNames]);

  const cssLines: [string, string][] = [
    ['font-family', `"${name}"`], ['font-size', `${size}px`], ['font-weight', String(wght)],
    ...(italic ? [['font-style', 'italic'] as [string, string]] : []),
    ...(ra ? [['font-variation-settings', `"ROND" ${rond}`] as [string, string]] : []),
    ['line-height', lh.toFixed(2)], ['text-align', align],
    ...(ls !== 0 ? [['letter-spacing', `${ls}em`] as [string, string]] : []),
    ...(featureCss ? [['font-feature-settings', featureCss] as [string, string]] : []),
  ];
  const cssText = cssLines.map(([k, v]) => `${k}: ${v};`).join('\n');
  const ladder = useMemo(() => weightLadder(meta?.instances).filter((i) => !/Italic/.test(i.name)), [meta?.instances]);
  const hasData = !!meta?.features.length;

  return <div className="tester">
    <aside className="t-panel" aria-label="Tester controls">
      <div className="t-group">
        <FamilyPicker label="Tester typeface" families={families} value={familyId} onChange={chooseFamily} />
      </div>
      <div className="t-group">
        <Range label="Size" min={10} max={220} value={size} onChange={setSize} suffix="px" />
        <Range label="Weight" min={wa?.min ?? 100} max={wa?.max ?? 900} value={wght} onChange={setWght}
          note={instanceName(meta?.instances, wght)} />
        {ra && <Range label={<>Roundness <code>ROND</code></>} min={ra.min} max={ra.max} value={rond} onChange={setRond} />}
        <Range label="Line height" min={0.8} max={2} step={0.01} value={lh} onChange={setLh} format={LH_FORMAT} />
        <Range label="Tracking" min={-0.1} max={0.25} step={0.005} value={ls} onChange={setLs}
          format={LS_FORMAT} suffix="em" />
        <button type="button" className="link-btn" aria-label="Auto tracking for this size and weight"
          title="Set tracking from the Bloxwap size and weight curve" onClick={() => setLs(bwTracking(size, wght))}>Auto tracking</button>
      </div>
      <div className="t-group t-inline">
        <Switch label="Italic" checked={italic} onChange={setItalic} disabled={!meta?.hasItalic} title={meta?.hasItalic ? undefined : `${name} has no italics`} />
        <Segmented label="Alignment" small value={align} onChange={setAlign} options={[
          { value: 'left', label: <AlignLeft aria-hidden="true" />, ariaLabel: 'Align left' },
          { value: 'center', label: <AlignCenter aria-hidden="true" />, ariaLabel: 'Align center' },
          { value: 'right', label: <AlignRight aria-hidden="true" />, ariaLabel: 'Align right' },
        ]} />
      </div>
      <div className="t-group">
        <label className="ctl"><span className="ctl-row"><span>Sample</span></span>
          <select value={sample} onChange={(e) => void applySample(e.target.value, familyId)}>
            <option value="pangram">Pangram</option>
            <option value="paragraph">Paragraph</option>
            <option value="numbers">Numbers &amp; prices</option>
            <option value="code">Code</option>
            {scriptSample(meta) && <option value="script">Native script</option>}
            <option value="charset">Character set</option>
            {sample === 'custom' && <option value="custom">Custom</option>}
          </select>
        </label>
        <label className="ctl"><span className="ctl-row"><span>Language <code>locl</code></span></span>
          <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={!langOptions.length && !lang}
            title={langOptions.length ? undefined : 'No localized forms in this family'}>
            <option value="">Default ({nativeLanguage ?? 'en'})</option>
            {langOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </div>
      <div className="t-group">
        <div className="ctl-row"><span>OpenType features</span><button type="button" className="link-btn" onClick={reset}>Reset</button></div>
        <FeatureButtons featureList={featureList} features={features} detailMap={detailMap}
          onHover={requestFeatureDetails} onToggle={toggleFeature} />
        <p className="t-hint">{hasData ? 'Generated from the font’s GSUB/GPOS tables. Hover a feature to see the characters it affects.' : 'Font data not available — showing standard features.'}</p>
      </div>
    </aside>

    <div className="t-main">
      <Segmented label="Tester view" role="tab" small className="t-views" value={view} onChange={setView}
        controls={(v) => `t-view-${v}`} tabIds={(v) => `t-tab-${v}`}
        options={[{ value: 'text', label: 'Text' }, { value: 'waterfall', label: 'Waterfall' }, { value: 'weights', label: 'Weights' }]} />
      <div className="t-view" id="t-view-text" role="tabpanel" aria-labelledby="t-tab-text" hidden={view !== 'text'}>
        <div ref={textRef} className="t-text" style={textStyle} lang={language} dir={dir} contentEditable suppressContentEditableWarning
          spellCheck={false} role="textbox" aria-multiline="true" aria-label="Type tester text, editable"
          onInput={(e) => { sampleGeneration.current++; setText((e.target as HTMLDivElement).innerText.replace(/\n+$/, '')); }} onPaste={plainPaste}>{SAMPLES.pangram}</div>
      </div>
      <div className="t-view" id="t-view-waterfall" role="tabpanel" aria-labelledby="t-tab-waterfall" hidden={view !== 'waterfall'}>
        <div className="waterfall">{view === 'waterfall' && WATERFALL.map((s) => <div className="wf-row" key={s}>
          <span className="mono-label">{s}px</span>
          <div className="wf-text" lang={language} dir={dir} style={{ ...base, fontWeight: wght, fontSize: s }}>{firstLine}</div>
        </div>)}</div>
      </div>
      <div className="t-view" id="t-view-weights" role="tabpanel" aria-labelledby="t-tab-weights" hidden={view !== 'weights'}>
        <div className="ladder">{view === 'weights' && ladder.map((i) => <button type="button" className="ld-row" key={i.weight}
          aria-pressed={pressedWeight === i.weight} title={`Set weight to ${i.weight}`}
          onClick={() => { setWght(i.weight); setPressedWeight(i.weight); toast(`Weight set to ${i.weight}`); }}>
          <span className="mono-label">{i.weight} {i.name}</span>
          <span className="ld-text" lang={language} dir={dir} style={{ ...base, fontWeight: i.weight }}>{firstLine}</span>
        </button>)}</div>
      </div>
      <div className="css-out">
        <pre className="css-code" role="region" aria-label="CSS for this setting, horizontally scrollable" tabIndex={0}>{cssLines.map(([k, v], i) => <span key={k}>{i ? '\n' : ''}<span className="k">{k}</span>: {v};</span>)}</pre>
        <CopyTextButton text={cssText} label="Copy CSS" />
        {lang && <p>Apply these styles to an element with <code>lang={JSON.stringify(lang)}</code>.</p>}
      </div>
    </div>
  </div>;
}
