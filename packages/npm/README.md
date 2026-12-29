<h1 align="center">Bloxwap Font</h1>

<p align="center"><strong>Rounded, open-source typefaces for interfaces, code, and screens. <a href="https://bloxwap.github.io/font/">Try the type tester</a>.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@bloxwap/font"><img alt="npm version" src="https://img.shields.io/npm/v/@bloxwap/font?style=flat-square&amp;color=blue"></a>
  <a href="https://www.npmjs.com/package/@bloxwap/font"><img alt="npm downloads" src="https://img.shields.io/npm/dm/@bloxwap/font?style=flat-square&amp;color=blue"></a>
  <a href="https://github.com/bloxwap/font/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/npm/l/@bloxwap/font?style=flat-square&amp;color=blue"></a>
</p>

## Features

- **Three core families, 14 companions.** Bloxwap Sans for interfaces and text, Bloxwap Mono for code with ligatures, and Bloxwap Pixel for displays and game-like moments, plus 14 matching companion families (17 families total) with shared proportions and weights.
- **11 scripts, 672 languages.** Sans and Mono companions cover Arabic, Armenian, Georgian, Hebrew, Japanese, Korean, and Simplified Chinese. Armenian and Georgian include italics; Arabic and Hebrew include mark positioning for joined and pointed text.
- **Variable and static fonts.** 24 variable fonts (`wght` 100–900, italics where applicable, and `ROND` 0–100 for Pixel) plus 216 static instances, shipping variable WOFF2s, Next.js loaders, and static native TTFs in one package.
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

Install only `@bloxwap/font` for web, Next.js, Expo, and React Native. All 17 families and every script companion are included in one package. Desktop formats (OTF and TTF) and static web formats are available from the [font binary release (`v0.4.0`)](https://github.com/bloxwap/font/releases/tag/v0.4.0).

## Release status

`0.4.3` is the current release on npm and GitHub. Expect breaking changes before `1.0`. See the [changelog](https://bloxwap.github.io/font/docs/changelog/) for full release history.

## Usage

### CSS

Import the complete stylesheet once:

```js
import '@bloxwap/font/css';
```

```css
body { font-family: "Bloxwap Sans", system-ui, sans-serif; }
code, pre { font-family: "Bloxwap Mono", ui-monospace, monospace; }
.score { font-family: "Bloxwap Pixel", monospace; font-variation-settings: "ROND" 60; }
```

Core CSS uses `latin`, `greek`, `cyrillic`, and `other` variable WOFF2s. Greek and Cyrillic include the documented shared combining marks, numbers, and punctuation; Latin is declared last and supplies independently matched common characters. Latin includes all Latin Extended, IPA, Vietnamese, Latin combining marks, punctuation, and currency. Latin-only Sans upright loads 186,332 bytes instead of 320,136 bytes.

One family name per style covers every script, with `unicode-range` loading each companion only when text uses that script. Each companion is also available under its own name (for example, `"Bloxwap Sans Arabic"`). The WOFF2 files are at `@bloxwap/font/fonts/<Family>/<Family>-Variable.woff2` (and `-Italic-Variable.woff2`). Subset files use `<Family>-Variable.<subset>.woff2` and `-Italic-Variable.<subset>.woff2`; the complete variable files remain available at the original paths for self-hosting and Next.js.

Shaping across mixed-script boundaries, such as Latin next to Greek inside one word, is outside the subset guarantee. The `@bloxwap/font/css/{sans,mono,pixel}-full` entries load complete core fonts for applications that need them. Weights 100–900 sit on one variable axis, with italics for Sans, Mono, Pixel, Armenian, and Georgian. Set Pixel's roundness with `font-variation-settings: "ROND" 0–100`.

### Next.js

The `next/font/local` exports require Next.js 15 or later (`next >= 15.0.0`):

```tsx
import { BloxwapSans } from '@bloxwap/font/sans';
import { BloxwapMono } from '@bloxwap/font/mono';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${BloxwapSans.variable} ${BloxwapMono.variable}`}>
      <body className={BloxwapSans.className}>{children}</body>
    </html>
  );
}
```

`BloxwapSans`, `BloxwapMono`, and `BloxwapPixel` come from `next/font/local`, so Next.js self-hosts them and preloads the complete normal face. `next/font/local` accepts only `path`, `weight`, and `style` per source; it cannot assign a different `unicode-range` to each source. Use the CSS entries above for automatic core subsetting. The italic is in the same family but is not preloaded: a page downloads it only when it renders italic text. `.variable` defines `--font-bloxwap-sans`, `--font-bloxwap-mono`, and `--font-bloxwap-pixel`:

```css
code, pre { font-family: var(--font-bloxwap-mono); }
```

Sans and Mono carry their script companions as a fallback family with `unicode-range`, so a page downloads a companion font only when its text uses that script. Set Pixel's roundness with `font-variation-settings: "ROND" 0–100`. Web and Next.js imports do not reference native assets.

### Expo / React Native

Use direct asset imports to bundle only the native faces your app needs:

```js
const regular = require('@bloxwap/font/native/assets/BloxwapSans/BloxwapSans-Regular.ttf');
const japanese = require('@bloxwap/font/native/assets/BloxwapSansJP/BloxwapSansJP-Regular.ttf');
```

Register only selected TTFs before rendering and use their exact keys as `fontFamily` with no `fontWeight` or `fontStyle` override. A direct entry such as `@bloxwap/font/native/assets/BloxwapSans/BloxwapSans-SemiBold.ttf` bundles only that face; a complete typed Metro asset map such as `@bloxwap/font/native/BloxwapSans` (e.g., `faces['BloxwapSans-SemiBold']`) references every weight and italic in that family. Prefer direct asset entries for strict bundle budgets.

The package installs the complete catalog; selective imports limit the application bundle, not npm's install size, and JavaScript tree shaking does not remove glyphs from font binaries. Native TTFs decode hash-pinned static WOFF2s while preserving glyph outlines, metrics, `cmap`, and `GSUB`/`GPOS` shaping features, stripping mobile-unused TrueType hinting bytecode/tables and `post` v2.0 glyph names for smaller bundles; each source is verified to match its named `OS/2.usWeightClass` tier, with `sourceWeight` recorded in the manifest. Static Pixel uses `ROND` 50, and all nine weights plus available italics are included. Physical native rendering still requires host/device validation. See [Cross-platform typography](https://bloxwap.github.io/font/docs/cross-platform/) for Next.js and Expo recipes, locale selection, scaling, licensing, and limitations.

### Tracking

The built-in spacing is tuned for text at every weight, so use `letter-spacing: 0` for body and UI text. Headings can tighten slightly as size grows (never tighter than `-0.016em`) and should ease off at heavy weights. See [Tracking by size](https://bloxwap.github.io/font/docs/usage/#tracking-by-size) for the curve, a table, and CSS tokens.

### Selective web and native assets

- `@bloxwap/font/manifest` — every built face's path, weight, style, ISO 15924 scripts, internal font version, package version, bytes, and SHA-256. Static faces include their package, package-relative path, unique registration name, and variable source hash.
- `@bloxwap/font/css/{sans,mono,pixel}` — one role with its script companions.
- `@bloxwap/font/sans-latin`, `@bloxwap/font/mono-latin` — compact Latin-basic Next.js loaders (~50 KB Sans, ~41 KB Mono) with metric-adjusted fallback and deferred companion scripts.
- `@bloxwap/font/css/{sans,mono}-latin-basic` — compact Latin-basic CSS subsets for Sans and Mono.
- `@bloxwap/font/css/{sans,mono,pixel}-core` — core subsets only (`sans-core`, `mono-core`, and `pixel-core`).
- `@bloxwap/font/css/{sans,mono,pixel}-full` — complete unsubsetted core variable fonts.
- `@bloxwap/font/css/{sans,mono}-{arabic,armenian,georgian,hebrew,jp,kr,sc}` — single companion script only, retaining `unicode-range` and `font-display: swap` behavior.
- `@bloxwap/font/native/assets/<Family>/<File>.ttf` — direct Metro `require()` entry for a chosen face without bundling other weights.
- `@bloxwap/font/native/<Family>` — typed Metro asset map covering every face in that family.

**Migrating from 0.1.3:** Replace `@bloxwap/font-native/<Family>` and `@bloxwap/font-native-<script>/<Family>` with `@bloxwap/font/native/<Family>`, and replace their `/assets/` paths with `@bloxwap/font/native/assets/`. Native registration names remain the same. The former `@bloxwap/font-native*` packages are deprecated with migration instructions and remain installable for existing applications.

## Release notes

Recent changes for `0.4.3`, `0.4.2`, `0.4.1`, `0.4.0`, `0.3.0`, and `0.2.0` are documented in the [changelog](https://bloxwap.github.io/font/docs/changelog/). Earlier packaging milestones:

### 0.1.5

Mono glyphs sit in the 600-unit cell, static `usWeightClass` values use the named tiers (200, 300, 600, 700, …), and every font's copyright names the Reserved Font Name "Bloxwap". Native faces continue to ship in `@bloxwap/font`, not in `@bloxwap/font-native*`.

### 0.1.4

Consolidated web fonts, Next.js loaders, and static native TTFs into `@bloxwap/font`. The separate `@bloxwap/font-native*` packages are deprecated with migration instructions and remain installable for existing applications.

## Building from a source checkout

Contributors building `@bloxwap/font` from a pinned checkout need Python 3.12 (typically managed via [uv](https://docs.astral.sh/uv/) with [fontmake](https://github.com/googlefonts/fontmake) and [fontTools](https://github.com/fonttools/fonttools)) with `fonttools[woff,unicode]==4.66.1` and `brotli==1.2.1`. Set `FONT_PYTHON` to that interpreter before running `npm pack`. No glyph sources are changed by packaging.

Static sources are pinned in `static-sources.json` to a release tag, family zip SHA-256, and every inner WOFF2 SHA-256. The build verifies `packages/font/fonts/<Family>/woff2/` first, then downloads only missing families from public release zips. An existing input with a mismatched hash fails the build. The default zip cache is `~/.cache/bloxwap-font/static-sources/<tag>/`; set `BLOXWAP_STATIC_SOURCES_CACHE` to override its root. CI uses job-local storage without GitHub cache saves. The manifest's `source` records `<asset>.zip:<family>/woff2/<file>.woff2@<tag>` and `sourceSha256` records the original WOFF2 bytes. Release zips and the package retain the SIL OFL 1.1 license.

After rebuilding fonts, run `packages/font/.venv/bin/python packages/npm/scripts/static_sources.py lock --tag v<upcoming-version>` from the repository root and commit the lock alongside the rebuilt variable fonts and site data. `lock` reads local zips in `apps/docs/public/downloads/`; `fetch` verifies dist inputs and fetches missing families (optionally `--family BloxwapSans`). The release script verifies the committed lock before uploading; the pinned release assets must be available before npm CI builds.

The build generates the complete package in parallel using one process per CPU. Source and output hashes validate cached native TTFs, so unchanged builds and packs skip decoding and rewriting them. Run `FONT_PYTHON=../font/.venv/bin/python npm test` from `packages/npm` after building to verify the manifest against the actual built files and binary metadata. For timings and pack sizes, see the repository's [benchmark harness](https://github.com/bloxwap/font/blob/main/bench/README.md).

## Documentation

- [Bloxwap Font documentation](https://bloxwap.github.io/font/docs/) — installation, usage, tracking by size, cross-platform setup, and changelog.
- [Type tester and specimens](https://bloxwap.github.io/font/) — interactive type tester, glyph charts, language coverage, and desktop downloads.
- [GitHub repository](https://github.com/bloxwap/font) — font sources, build pipeline, issue tracker, and release zips.

## License

[SIL Open Font License 1.1](https://github.com/bloxwap/font/blob/main/LICENSE). © 2026 Bloxwap, Inc. "Bloxwap" is a Reserved Font Name; modified versions may not use it without explicit written permission.
