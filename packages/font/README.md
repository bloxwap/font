<h1 align="center">@bloxwap/font-source</h1>

<p align="center"><strong>Type design and build sources for <a href="../../README.md">Bloxwap Font</a> (Sans, Mono, Pixel, and their Arabic, Armenian, Georgian, Hebrew, Japanese (JP), Korean (KR), and Simplified Chinese (SC) companions). <a href="https://bloxwap.github.io/font/">Try the type tester</a>.</strong></p>

## Commands

From the repository root (or `bun run <script>` in this directory):

| Command | What it does |
| --- | --- |
| `bun run fonts:setup` | Create `.venv` (Python 3.12 via [uv](https://docs.astral.sh/uv/)) with hash-pinned packages from `requirements-lock.txt` (`--require-hashes --no-deps`) |
| `bun run fonts:build` | Build every family; `bun run fonts:build sans mono` for selected ones |
| `bun run fonts:web` | Re-package existing builds for the website (`apps/docs/public`) |
| `bun run fonts:check` | Master compatibility + folded-stroke checks |
| `bun run fonts:qa` | OpenType Sanitizer on every file, language coverage, script shaping, and mark/italic checks |
| `bun run fonts:release` | Upload the download zips to the GitHub Release for the current version |

`JOBS` limits one shared pool for source generation, variable builds, instance generation, and static compiles across all requested families. It defaults to `nproc` on Linux or `sysctl -n hw.ncpu` on macOS. For example, `JOBS=4 bun run fonts:build pixel` uses at most four compile processes. The pool starts SC, JP, and KR first, then other companions, then Sans, Mono, and Pixel, and reports `max concurrency: N (JOBS=J)` when it finishes. Lower `JOBS` to fit available memory, especially for CJK and Pixel builds.

Each static worker interpolates one instance in memory and compiles its OTF and TTF together through fontmake's Python API, using the same overlap filters and compiler options as the CLI. Workers reuse loaded masters, and each instance shares verified unions only for identical input contours and reuses matching compiled layout features across formats. The build does not write instance UFOs. `tools/make_instances.py DESIGNSPACE OUTDIR` still writes them when needed, in parallel with the same `JOBS` limit. To compile existing sources without regenerating masters or variable fonts, run `JOBS=6 .venv/bin/python tools/build_pool.py --static-only sans` from this directory. Per-instance interpolation and compile timings are written to `build/<family>/timings/`.

Overlap validation precomputes the Bézier sampling basis, computes reference winding once per union, and buckets edges by sample row before testing winding. The verification grid, boundary rules, and jitter attempts stay the same.

Post-processing regenerates site data only for the requested families and keeps the other families' summaries. `tools/site_data.py` uses a process pool (CPU count by default, overridden with `SITE_DATA_JOBS`) and caches successful Hyperglot language results in `.hyperglot-cache/`, keyed by font SHA-256 and Hyperglot version. Deleting that ignored directory forces fresh language analysis.

Run the pipeline regression checks with `.venv/bin/python -m unittest discover -s tools -p 'test_*.py'` from this directory.

## Web subsets

Regenerate core subsets directly from the committed variable WOFF2s, without rebuilding fonts:

```sh
packages/font/.venv/bin/python packages/font/tools/webfonts.py --subsets
packages/font/.venv/bin/python packages/font/tools/test_subsets.py
```

Run these from the repository root. The postprocess pipeline also generates subsets before writing the web stylesheet. Output is `apps/docs/public/fonts/<PS>/variable/subsets/`; full variable files and desktop zips remain available. All layout features, hinting, name records, and variable axes are retained for the selected glyphs. Source timestamps are preserved for deterministic WOFF2 output. Subsets carry the SIL OFL license.

Latin includes every Latin-script character, including IPA and Vietnamese. Greek and Cyrillic also include shared marks and common characters, so combining clusters, word punctuation, and numbers can shape within the script font. Latin is emitted last and wins when the browser selects a shared character independently.

The explicit overlap policy is `SHARED_RANGES` in `tools/webfonts.py`, intersected with the source cmap and Unicode **Common** or **Inherited** script properties:

```text
U+0000-0040, U+005B-0060, U+007B-00BF, U+00D7, U+00F7,
U+02B9-02FF, U+0300-036F, U+0374, U+037E, U+0387,
U+1AB0-1AFF, U+1DC0-1DFF, U+2000-206F, U+2070-209F,
U+20A0-20CF, U+2113, U+2116, U+2122, U+2190, U+2192,
U+2194, U+21D2, U+2E00-2E7F, U+FE20-FE2F, U+FEFF, U+FFFD
```

The union covers the source cmap; pairwise overlaps outside this set fail the coverage test. Hinting tables, source bounding boxes, OS/2 bytes, and hhea metrics are retained. The hhea metric count changes to describe the subset's glyph count.

## Layout

```text
tools/bwfont/           the design
  skeleton.py           glyph drawing DSL (center-line skeletons)
  geometry.py           stroker: elliptical pen, round caps, structural plans
  glyphs/               glyph modules (Latin, Greek, Cyrillic, symbols, Arabic, Hangul, Han …)
  han/                  CJK ideograph engine, components, and IDS decompositions
  hangul/  arabic/      Hangul jamo engine, Arabic rasm × joining-form kit
  pixel/                Bloxwap Pixel bitmaps and generator
  families.py           the family catalog: packs, axes, metrics
tools/generate.py       skeletons → UFO masters + designspaces (sources/)
tools/build_all.sh      shared build pool → postprocess
tools/build_pool.py     bounded generation + variable/instance/static compilation
tools/compile_static.py paired in-memory OTF/TTF compilation
tools/postprocess.py    hinting, WOFF/WOFF2, fonts/ distribution, website copies, and zips
fonts/                  the distribution: <Family>/{variable,otf,ttf,woff2,woff} (generated, ignored)
```

`build/`, `sources/`, and `fonts/` are generated (and ignored); the zips ship as GitHub Release assets.

## Design

Every glyph is a skeleton drawn in Python and expanded with an elliptical pen into round-capped outlines, so all masters (Thin/Regular/Black × upright/italic) come from the same code and stay point-compatible. Accented letters, script look-alikes, small caps, and numerals are derived automatically.

- [DESIGN.md](DESIGN.md) — drawing API, metrics, and style rules.
- [HAN.md](HAN.md) — how Chinese characters are composed from stroke-drawn components following our own IDS decompositions (verified against Unihan stroke counts).

Design tools (run here):

```sh
.venv/bin/python tools/check_glyphs.py [module]
.venv/bin/python tools/check_cusps.py [module]
.venv/bin/python tools/check_scripts.py  # compiled companions: coverage, shaping, spacing, web faces
.venv/bin/python tools/dev_preview.py out.png "Hamburg" --stems 22,84,180
.venv/bin/python tools/han_check.py --sheet out.png --chars 明想林河
.venv/bin/python tools/render.py "fonts/BloxwapSans/variable/BloxwapSans[wght].ttf" out.png "Text" --wghts 100,400,900
```

## License

[SIL Open Font License 1.1](../../LICENSE). © 2026 Bloxwap, Inc. "Bloxwap" is a Reserved Font Name; modified versions may not use it without explicit written permission.

Unihan data in `tools/bwfont/han/*.tsv` is © Unicode, Inc. (Unicode License v3).
