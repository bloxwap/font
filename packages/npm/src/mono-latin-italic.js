import localFont from 'next/font/local';

// Non-preloaded italic companion for ./mono-latin.js. Must keep the same const name `BloxwapMono`
// so Next.js 15+ registers it into the same font-family as the normal face.
const BloxwapMono = localFont({
  src: [{ path: '../fonts/BloxwapMono/BloxwapMono-Italic-Variable.latin-basic.woff2', weight: '100 900', style: 'italic' }],
  display: 'swap',
  preload: false,
  adjustFontFallback: 'Arial',
});

export default BloxwapMono;
