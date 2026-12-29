import localFont from 'next/font/local';
// Latin-only / deferred-script loader: omits companion script stylesheets so CJK/Arabic/Hebrew/etc.
// companions stay off the initial critical path (import @bloxwap/font/css/sans-* on demand).
import './sans-latin-italic.js';

/**
 * Bloxwap Sans (Latin-basic) for Next.js: compact variable weight 100–900 Latin-basic subset (~50 KB)
 * with non-preloaded italics and metric-adjusted fallback; `variable` sets --font-bloxwap-sans.
 */
export const BloxwapSans = localFont({
  src: [{ path: '../fonts/BloxwapSans/BloxwapSans-Variable.latin-basic.woff2', weight: '100 900' }],
  variable: '--font-bloxwap-sans',
  display: 'swap',
  adjustFontFallback: 'Arial',
  fallback: ['ui-rounded', 'system-ui', 'sans-serif'],
});
