import localFont from 'next/font/local';
// Latin-only / deferred-script loader: omits companion script stylesheets so CJK/Arabic/Hebrew/etc.
// companions stay off the initial critical path (import @bloxwap/font/css/mono-* on demand).
import './mono-latin-italic.js';

/**
 * Bloxwap Mono (Latin-basic) for Next.js: compact variable weight 100–900 Latin-basic subset (~41 KB)
 * with non-preloaded italics and metric-adjusted fallback; `variable` sets --font-bloxwap-mono.
 */
export const BloxwapMono = localFont({
  src: [{ path: '../fonts/BloxwapMono/BloxwapMono-Variable.latin-basic.woff2', weight: '100 900' }],
  variable: '--font-bloxwap-mono',
  display: 'swap',
  adjustFontFallback: 'Arial',
  fallback: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
});
