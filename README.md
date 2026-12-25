<h1 align="center">Bloxwap Font</h1>

<p align="center"><strong>Rounded, open-source typefaces for interfaces, code, and screens. <a href="https://bloxwap.github.io/font/">Try the type tester</a>.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@bloxwap/font"><img alt="npm version" src="https://img.shields.io/npm/v/@bloxwap/font?style=flat-square&amp;color=blue"></a>
  <a href="https://www.npmjs.com/package/@bloxwap/font"><img alt="npm downloads" src="https://img.shields.io/npm/dm/@bloxwap/font?style=flat-square&amp;color=blue"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/npm/l/@bloxwap/font?style=flat-square&amp;color=blue"></a>
</p>

## Features

- **Three core families, 14 companions.** Sans for interfaces and text, Mono for code with ligatures, and Pixel for displays and game-like moments, plus 14 matching companion families (17 families total) with shared proportions and weights.
- **11 scripts, 672 languages.** Sans and Mono companions cover Arabic, Armenian, Georgian, Hebrew, Japanese, Korean, and Simplified Chinese. Armenian and Georgian include italics; Arabic and Hebrew include mark positioning for joined and pointed text.
- **Variable and static fonts.** 24 variable fonts (`wght` 100–900, italics where applicable, and `ROND` 0–100 for Pixel) plus 216 static instances, available as OTF, TTF, WOFF2, and WOFF.
- **Clean-room design.** All 19,387 characters drawn from scratch, in the spirit of Inter and Geist. No outlines copied, traced, or derived from any other font.

| Family | For | Axes |
| --- | --- | --- |
| **Bloxwap Sans** | Interfaces and text | `wght` 100–900 · italics |
| **Bloxwap Mono** | Code and terminals, with code ligatures | `wght` 100–900 · italics |
| **Bloxwap Pixel** | Displays, tickers, and game-like moments | `wght` 100–900 · `ROND` 0–100 · italics |
| **Sans / Mono Arabic** | Arabic, Persian, Urdu, Pashto, Kurdish, Sindhi, Uyghur, Jawi… | `wght` 100–900 |
| **Sans / Mono Armenian** | Armenian, proportioned for multilingual text | `wght` 100–900 · italics |
| **Sans / Mono Georgian** | Mkhedruli and Mtavruli uppercase | `wght` 100–900 · italics |
| **Sans / Mono Hebrew** | Hebrew and full Niqqud | `wght` 100–900 |
| **Sans / Mono JP** | Japanese kana and Jōyō kanji | `wght` 100–900 |
| **Sans / Mono KR** | Korean (all 11,172 Hangul syllables) | `wght` 100–900 |
| **Sans / Mono SC** | Simplified Chinese (3,500 standard characters) | `wght` 100–900 |

## Installation

```sh
npm install @bloxwap/font
```

The package includes variable web fonts, Next.js loaders, and static native TTFs. Download desktop fonts and static web formats from the [font binary release (`v0.4.0`)](https://github.com/bloxwap/font/releases/tag/v0.4.0).

## Release status

`0.4.1` is the current release on npm and GitHub. Expect breaking changes before `1.0`. See the [changelog](https://bloxwap.github.io/font/docs/changelog/) for release history.

## Usage

### CSS

Import the complete stylesheet once:

```js
import '@bloxwap/font/css';
```

```css
body { font-family: "Bloxwap Sans", system-ui, sans-serif; }
code, pre { font-family: "Bloxwap Mono", ui-monospace, monospace; }
.score {
  font-family: "Bloxwap Pixel", monospace;
  font-variation-settings: "ROND" 60;
}
```

Or use the hosted stylesheet:

```html
<link rel="stylesheet" href="https://bloxwap.github.io/font/bloxwap-font.css">
```

Sans and Mono use one family name across their companion scripts, with `unicode-range` loading each companion only when needed. Core CSS splits Latin, Greek, Cyrillic, and remaining characters into subsets; Latin-only Sans upright loads 186,332 bytes instead of 320,136 bytes. Shaping across mixed-script subset boundaries is not guaranteed. For production, prefer [self-hosting](https://bloxwap.github.io/font/docs/installation/#self-host-with-font-face) over the hosted stylesheet.

### Next.js

The `next/font/local` exports require Next.js 15 or later (`next >= 15.0.0`):

```tsx
import { BloxwapSans } from '@bloxwap/font/sans';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={BloxwapSans.variable}>
      <body className={BloxwapSans.className}>{children}</body>
    </html>
  );
}
```

`BloxwapSans.variable` defines `--font-bloxwap-sans`; Mono and Pixel have equivalent exports. These loaders preload the complete normal core face because `next/font/local` cannot set `unicode-range` per source. Use the CSS entries for automatic core subsets. See [Installation](https://bloxwap.github.io/font/docs/installation/#nextjs) for italics, selective CSS, and framework setup.

### Expo / React Native

```js
const regular = require('@bloxwap/font/native/assets/BloxwapSans/BloxwapSans-Regular.ttf');
const japanese = require('@bloxwap/font/native/assets/BloxwapSansJP/BloxwapSansJP-Regular.ttf');
```

Register selected TTFs before rendering. Direct asset imports bundle only the faces used; a complete map such as `@bloxwap/font/native/BloxwapSans` includes every weight in that family. npm installs the full catalog either way. See [Cross-platform typography](https://bloxwap.github.io/font/docs/cross-platform/) for registration names, native limitations, and migration from the former `@bloxwap/font-native*` packages.

### Tracking

Built-in spacing is tuned for text at every weight, so use `letter-spacing: 0` for body and UI text. Headings can tighten slightly as size grows (never tighter than `-0.016em`) and should ease off at heavy weights. See [Tracking by size](https://bloxwap.github.io/font/docs/usage/#tracking-by-size) for the curve, table, and CSS tokens.

## Documentation

- [Documentation](https://bloxwap.github.io/font/docs/) — guides, installation, tracking by size, cross-platform setup, and changelog.
- [Type tester and specimens](https://bloxwap.github.io/font/) — interactive type tester, glyph charts, language coverage, and downloads.
- [`@bloxwap/font` package README](packages/npm/README.md) — selective CSS subpaths, `@bloxwap/font/manifest`, and native asset packaging.
- [`@bloxwap/font-source` README](packages/font/README.md) — skeleton design tools, build pipeline, and core web subsetting.

## Development

This Bun workspace contains the type design and build tools in [`packages/font`](packages/font), the published package in [`packages/npm`](packages/npm), and the documentation site in [`apps/docs`](apps/docs).

```sh
bun install --frozen-lockfile
bun run fonts:setup     # Python 3.12 toolchain via uv
bun run fonts:build     # build every family and the website assets
bun run docs:check      # type-check the documentation
bun run build           # assemble the @bloxwap/font package and manifest
bun run test            # verify the @bloxwap/font package and manifest
(cd apps/docs && bun run test:unit)  # run documentation unit tests
bun run dev             # start the local docs site and type tester
```

The docs site and type tester run locally at `http://localhost:3904`.

Font builds require Python 3.12 and [uv](https://docs.astral.sh/uv/); the pinned toolchain includes [fontmake](https://github.com/googlefonts/fontmake) and [fontTools](https://github.com/fonttools/fonttools).

Static web fonts ship in per-family release zips; Git and GitHub Pages track only variable WOFF2s. Native package builds verify local dist sources or download hash-pinned release zips using `packages/npm/static-sources.json`. Commit that lock with font rebuilds. See [Building from source](https://bloxwap.github.io/font/docs/building/) for selective builds, packaging, releases, and documentation checks.

## License

[SIL Open Font License 1.1](LICENSE). © 2026 Bloxwap, Inc. "Bloxwap" is a Reserved Font Name; modified versions may not use it without explicit written permission.
