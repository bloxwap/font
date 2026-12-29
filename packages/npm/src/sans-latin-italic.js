import localFont from 'next/font/local';

// Non-preloaded italic companion for ./sans-latin.js. Must keep the same const name `BloxwapSans`
// so Next.js 15+ registers it into the same font-family as the normal face.
const BloxwapSans = localFont({
  src: [{ path: '../fonts/BloxwapSans/BloxwapSans-Italic-Variable.latin-basic.woff2', weight: '100 900', style: 'italic' }],
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Arial',
});

export default BloxwapSans;
