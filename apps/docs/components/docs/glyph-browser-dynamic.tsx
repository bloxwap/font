'use client';

import dynamic from 'next/dynamic';
import { Spinner } from '@bloxwap/hig/react/status';
import type { GlyphFamily } from '@/lib/types';

const GlyphBrowser = dynamic(
  () => import('@/components/home/glyph-browser').then((m) => m.GlyphBrowser),
  { ssr: false, loading: () => <div className="g-empty"><Spinner label="Loading glyph browser" /></div> },
);

/** Lazy client wrapper so GlyphBrowser JS only downloads on docs pages that mount it. */
export function GlyphBrowserDynamic(props: { families: GlyphFamily[]; initial?: string; eyebrow?: string | null }) {
  return <GlyphBrowser {...props} />;
}
