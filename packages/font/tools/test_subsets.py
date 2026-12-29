#!/usr/bin/env python3
"""Subset coverage, retained font data and shaping checks. SIL OFL-1.1.

Run with the font venv. HarfBuzz compares whole single-script samples and each
CSS-selected run with the full font, including the former Latin boundary probes.
"""
from __future__ import annotations

import io
import os
import re
import unittest
from concurrent.futures import ProcessPoolExecutor
from itertools import combinations
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote, unquote, urlsplit
from weakref import WeakKeyDictionary

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.subset import parse_unicodes

import webfonts
from webfonts import GROUPS, PUBLIC, SHARED_CODEPOINTS, _faces, core_subsets, subset_path

try:
    import uharfbuzz as hb
except ImportError:
    hb = None

SAMPLES = {
    'en': 'AVATAR office fi fl 1234',
    'fr': 'Été français déjà vu',
    'de': 'Fünf große Vögel',
    'pl': 'Zażółć gęślą jaźń',
    'cs': 'Příliš žluťoučký kůň úpěl ďábelské ódy',
    'tr': 'İstanbul ışıkları, Çeşme ve güzel Türkçe',
    'vi': 'Tiếng Việt rất đẹp',
    'el': 'Αλφάβητο Ελληνικά',
    'ru': 'Съешь ещё этих булок',
    'uk': 'Ще не вмерла України і слава, і воля',
}
SHAPERS = WeakKeyDictionary()
GLYPH_SIGS = WeakKeyDictionary()


def _glyph_signature(font, gid):
    """Canonical outline + metric + variation signature for a GID (independent of post glyph names)."""
    sigs = GLYPH_SIGS.get(font)
    if sigs is None:
        sigs = {}
        GLYPH_SIGS[font] = sigs
    sig = sigs.get(gid)
    if sig is not None:
        return sig
    name = font.getGlyphName(gid)
    hmtx = font['hmtx'][name]
    glyf = font['glyf']
    g = glyf[name]
    coords, end_pts, flags = g.getCoordinates(glyf)
    gvar = tuple((tuple(sorted(v.axes.items())), tuple(v.coordinates)) for v in font['gvar'].variations.get(name, ())) if 'gvar' in font else ()
    sig = (hmtx, tuple(coords), tuple(end_pts), tuple(flags), gvar)
    sigs[gid] = sig
    return sig


def font_runs(text, groups):
    # Common characters join the script they occur in, preserving whole words,
    # combining clusters and punctuation. Latin is preferred for common-only text.
    scripts = {name for name in ['latin', 'greek', 'cyrillic']
               if any(ord(char) in groups[name] - SHARED_CODEPOINTS for char in text)}
    if len(scripts) <= 1:
        name = next(iter(scripts), 'latin')
        if set(map(ord, text)) <= groups[name]:
            return [[name, text]]
    runs = []
    for char in text:
        name = next(name for name, cps in groups.items() if ord(char) in cps)
        if runs and runs[-1][0] == name:
            runs[-1][1] += char
        else:
            runs.append([name, char])
    return runs


def shape(font, text, location, language, features=None):
    if hb is None:
        if features is not None:
            raise RuntimeError('uharfbuzz is required to verify OpenType feature shaping')
        from fontTools.varLib.instancer import instantiateVariableFont
        instance = instantiateVariableFont(font, location, inplace=False)
        cmap = instance.getBestCmap()
        return [(_glyph_signature(instance, instance.getGlyphID(cmap[ord(c)])), instance['hmtx'][cmap[ord(c)]]) for c in text]
    # HarfBuzz needs an SFNT, not a compressed WOFF2 container.
    shaped = SHAPERS.get(font)
    if shaped is None:
        data = io.BytesIO()
        flavor = font.flavor
        font.flavor = None
        font.save(data)
        font.flavor = flavor
        shaped = hb.Font(hb.Face(data.getvalue()))
        SHAPERS[font] = shaped
    shaped.set_variations(location)
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    buffer.language = language
    hb.shape(shaped, buffer, features)
    return [(_glyph_signature(font, info.codepoint), pos.x_advance, pos.y_advance,
             pos.x_offset, pos.y_offset) for info, pos in zip(buffer.glyph_infos, buffer.glyph_positions)]


def _to_sfnt_bytes(font):
    data = io.BytesIO()
    flavor = font.flavor
    font.flavor = None
    font.save(data)
    font.flavor = flavor
    return data.getvalue()


def _decode_face_group(path_str):
    path = Path(path_str)
    with TTFont(path, recalcTimestamp=False) as full:
        groups = core_subsets(set(full.getBestCmap()))
        full_sfnt = _to_sfnt_bytes(full)
    subset_sfnts = {}
    for name in groups:
        with TTFont(subset_path(path, name), recalcTimestamp=False) as sub:
            subset_sfnts[name] = _to_sfnt_bytes(sub)
    return path_str, full_sfnt, groups, subset_sfnts


def _check_face_coverage(args):
    path_str, rules = args
    path = Path(path_str)
    with TTFont(path, recalcTimestamp=False) as full:
        full_cmap = set(full.getBestCmap())
        groups = core_subsets(full_cmap)
        for left, right in combinations(groups.values(), 2):
            assert left & right <= SHARED_CODEPOINTS, (path.name, 'unexpected shared overlap')
        full_keys = set(full.keys())
        full_os2_raw = full.reader['OS/2']
        full_fvar = full['fvar'].compile(full)
        full_name = full['name'].compile(full)
        full_hhea = {field: value for field, value in full['hhea'].__dict__.items()
                     if field not in {'tableTag', 'numberOfHMetrics'}}
        full_head = {field: getattr(full['head'], field)
                     for field in ['xMin', 'yMin', 'xMax', 'yMax', 'unitsPerEm', 'flags']}
        full_extra = {tag: full[tag].compile(full)
                      for tag in ['fpgm', 'prep', 'cvt ', 'gasp', 'STAT', 'avar'] if tag in full}
        full_cmap_map = full.getBestCmap()
        full_hmtx = full['hmtx']
        full_glyf = full['glyf']
        full_gvar = full['gvar'].variations
        full_sigs = set()
        for fg in full.getGlyphOrder():
            coords, end_pts, flags = full_glyf[fg].getCoordinates(full_glyf)
            bc = full_glyf[fg].program.getBytecode() if hasattr(full_glyf[fg], 'program') else b''
            gv = tuple((tuple(sorted(v.axes.items())), tuple(v.coordinates)) for v in full_gvar[fg])
            full_sigs.add((full_hmtx[fg], tuple(coords), tuple(end_pts), tuple(flags), bc, gv))
        seen = set()
        for name, cps in groups.items():
            sub_path = subset_path(path, name)
            with TTFont(sub_path) as font:
                seen |= cps
                sub_cmap = font.getBestCmap()
                assert set(sub_cmap) == cps, (path.name, name, 'cmap')
                relative = sub_path.relative_to(PUBLIC).as_posix()
                assert rules[relative] & full_cmap == cps, (path.name, name, 'unicode-range')
                assert font['fvar'].compile(font) == full_fvar, (path.name, name, 'fvar')
                assert font['name'].compile(font) == full_name, (path.name, name, 'name')
                assert font['post'].formatType == 3.0, (path.name, name, 'post format 3.0')
                assert font['post'].isFixedPitch == full['post'].isFixedPitch, (path.name, name, 'post isFixedPitch')
                assert font['head'].created == full['head'].created, (path.name, name, 'created')
                assert font['head'].modified == full['head'].modified, (path.name, name, 'modified')
                assert font['OS/2'].fsType == full['OS/2'].fsType, (path.name, name, 'fsType')
                assert set(font.keys()) == full_keys, (path.name, name, 'tables')
                assert font.reader['OS/2'] == full_os2_raw, (path.name, name, 'OS/2')
                for field, value in full_hhea.items():
                    assert getattr(font['hhea'], field) == value, (path.name, name, field)
                for field, value in full_head.items():
                    assert getattr(font['head'], field) == value, (path.name, name, field)
                assert 'Open Font License' in font['name'].getDebugName(13), (path.name, name, 'license')
                for tag, expected_bytes in full_extra.items():
                    assert font[tag].compile(font) == expected_bytes, (path.name, name, tag)
                font_hmtx = font['hmtx']
                font_glyf = font['glyf']
                font_gvar = font['gvar'].variations
                # Verify encoded glyphs match the full font's exact glyph for each codepoint.
                for cp, sub_g in sub_cmap.items():
                    full_g = full_cmap_map[cp]
                    assert font_hmtx[sub_g] == full_hmtx[full_g], (path.name, name, hex(cp), 'hmtx')
                    assert font_glyf[sub_g].getCoordinates(font_glyf) == full_glyf[full_g].getCoordinates(full_glyf), (path.name, name, hex(cp), 'glyf')
                    if hasattr(full_glyf[full_g], 'program'):
                        assert (font_glyf[sub_g].program.getBytecode()
                                == full_glyf[full_g].program.getBytecode()), (path.name, name, hex(cp), 'bytecode')
                    a = [(v.axes, v.coordinates) for v in font_gvar[sub_g]]
                    b = [(v.axes, v.coordinates) for v in full_gvar[full_g]]
                    assert a == b, (path.name, name, hex(cp), 'gvar')
                # Verify every retained glyph (including unencoded alternates/ligatures) matches full font data.
                for glyph in font.getGlyphOrder():
                    coords, end_pts, flags = font_glyf[glyph].getCoordinates(font_glyf)
                    bc = font_glyf[glyph].program.getBytecode() if hasattr(font_glyf[glyph], 'program') else b''
                    gv = tuple((tuple(sorted(v.axes.items())), tuple(v.coordinates)) for v in font_gvar[glyph])
                    assert (font_hmtx[glyph], tuple(coords), tuple(end_pts), tuple(flags), bc, gv) in full_sigs, (path.name, name, glyph)
        assert seen == full_cmap, (path.name, 'union cmap')
    return path.name


class Subsets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._faces_by_family = {family: _faces(family, PUBLIC) for family in GROUPS}
        all_paths = [str(path) for sources in cls._faces_by_family.values() for _style, path in sources]
        workers = min(os.cpu_count() or 1, len(all_paths))
        with ProcessPoolExecutor(max_workers=workers) as pool:
            loaded = list(pool.map(_decode_face_group, all_paths))
        cls._groups = {}
        cls._fonts = {}
        cls._open_fonts = []
        for path_str, full_sfnt, groups, subset_sfnts in loaded:
            path = Path(path_str)
            full_font = TTFont(io.BytesIO(full_sfnt), recalcTimestamp=False, lazy=True)
            cls._open_fonts.append(full_font)
            if hb is not None:
                SHAPERS[full_font] = hb.Font(hb.Face(full_sfnt))
            sub_fonts = {}
            for name, sfnt in subset_sfnts.items():
                sub_font = TTFont(io.BytesIO(sfnt), recalcTimestamp=False, lazy=True)
                cls._open_fonts.append(sub_font)
                if hb is not None:
                    SHAPERS[sub_font] = hb.Font(hb.Face(sfnt))
                sub_fonts[name] = sub_font
            cls._groups[path] = groups
            cls._fonts[path] = (full_font, sub_fonts)

    @classmethod
    def tearDownClass(cls):
        for font in getattr(cls, '_open_fonts', ()):
            font.close()
        cls._open_fonts = []

    def test_coverage_shared_overlap_and_preserved_font_data(self):
        css = (PUBLIC / 'bloxwap-font.css').read_text(encoding='utf-8')
        rules = {}
        for face in re.findall(r'@font-face\s*\{[^}]*\}', css):
            url = re.search(r'url\("([^\"]+)"\)', face)[1]
            ranges = re.search(r'unicode-range:\s*([^;\}]+)', face)
            if ranges:
                rules[unquote(urlsplit(url).path)] = set(parse_unicodes(ranges[1]))
        tasks = []
        for family in GROUPS:
            sources = self._faces_by_family[family]
            self.assertEqual(len(sources), 2)
            for _style, path in sources:
                positions = [css.index(quote(subset_path(path, name).name))
                             for name in ['other', 'cyrillic', 'greek', 'latin']]
                self.assertEqual(positions, sorted(positions), 'Latin must win shared character matching')
                tasks.append((str(path), rules))
        workers = min(os.cpu_count() or 1, len(tasks))
        with ProcessPoolExecutor(max_workers=workers) as pool:
            checked = list(pool.map(_check_face_coverage, tasks))
        self.assertEqual(len(checked), len(tasks))

    def test_shaping_matches_full_font(self):
        feature_sets = [None, {'kern': True, 'smcp': True, 'calt': True,
                               'dlig': True, 'pnum': True, 'ss01': True}]
        for family in GROUPS:
            locations = [{'wght': w} for w in [100, 400, 900]]
            if family == 'pixel':
                locations = [dict(loc, ROND=r) for loc in locations for r in [0, 50, 100]]
            for _style, path in self._faces_by_family[family]:
                full, fonts = self._fonts[path]
                groups = self._groups[path]
                for language, text in SAMPLES.items():
                    runs = font_runs(text, groups)
                    for loc in locations:
                        for features in feature_sets:
                            actual = []
                            for name, run in runs:
                                shaped_run = shape(fonts[name], run, loc, language, features)
                                actual.extend(shaped_run)
                                if len(runs) > 1:
                                    with self.subTest(path=path.name, language=language, run=run,
                                                      location=loc, features=features):
                                        self.assertEqual(shaped_run, shape(full, run, loc, language, features))
                            with self.subTest(path=path.name, language=language, location=loc,
                                              sample=text, features=features):
                                self.assertEqual(actual, shape(full, text, loc, language, features))

    def test_cross_subset_boundary_parity(self):
        # These formerly crossed Latin/Latin Extended font files. They must now
        # shape together, in both styles, including decomposed Latin accents.
        text = 'Tą Vą TŁ AV\u0301 A\u0301'
        for family in GROUPS:
            for _style, path in self._faces_by_family[family]:
                full, fonts = self._fonts[path]
                groups = self._groups[path]
                self.assertEqual(font_runs(text, groups), [['latin', text]])
                font = fonts['latin']
                for weight in [100, 400, 900]:
                    with self.subTest(path=path.name, weight=weight):
                        self.assertEqual(shape(font, text, {'wght': weight}, 'pl'),
                                         shape(full, text, {'wght': weight}, 'pl'))

    def test_mono_code_ligatures(self):
        text = 'a -> b => c != d; x <= y && z !== 0'
        for _style, path in self._faces_by_family['mono']:
            full, fonts = self._fonts[path]
            font = fonts['latin']
            self.assertTrue(set(map(ord, text)) <= set(font.getBestCmap()))
            for weight in [100, 400, 900]:
                for features in [None, {'calt': True, 'dlig': True}, {'calt': False, 'dlig': False}]:
                    with self.subTest(path=path.name, weight=weight, features=features):
                        self.assertEqual(shape(font, text, {'wght': weight}, 'en', features),
                                         shape(full, text, {'wght': weight}, 'en', features))

    def test_script_shared_combining_marks(self):
        # Shared marks must remain encoded in each script font, including stress
        # accents without a precomposed Unicode character.
        for family in GROUPS:
            for _style, path in self._faces_by_family[family]:
                full, fonts = self._fonts[path]
                for name, text, language in [('cyrillic', 'мо\u0301ре', 'ru'),
                                              ('greek', 'α\u0304\u0301', 'el')]:
                    with self.subTest(path=path.name, script=name, text=text):
                        self.assertEqual(shape(fonts[name], text, {'wght': 400}, language),
                                         shape(full, text, {'wght': 400}, language))


class WebfontsEdgeTests(unittest.TestCase):
    def test_write_css_handles_sparse_latin_only_subsets(self):
        with TemporaryDirectory() as tmp:
            pub = Path(tmp) / 'public'
            var_dir = pub / 'fonts/BloxwapSans/variable'
            var_dir.mkdir(parents=True)
            fb = FontBuilder(1000, isTTF=True)
            fb.setupGlyphOrder(['.notdef', 'A'])
            fb.setupCharacterMap({0x41: 'A'})
            pen = TTGlyphPen(None)
            pen.moveTo((0, 0)); pen.lineTo((500, 0)); pen.lineTo((500, 700)); pen.closePath()
            fb.setupGlyf({'.notdef': pen.glyph(), 'A': pen.glyph()})
            fb.setupHorizontalMetrics({'.notdef': (500, 0), 'A': (600, 0)})
            fb.setupHorizontalHeader(ascent=800, descent=-200)
            fb.setupNameTable({'familyName': 'Bloxwap Sans', 'styleName': 'Regular'})
            fb.setupOS2()
            fb.setupPost()
            fb.font.flavor = 'woff2'
            fb.font.save(var_dir / 'BloxwapSans[wght].woff2')
            webfonts.write_subsets(pub, include_latin_basic=True)
            version = webfonts.write_css(pub, version='deadbeef00')
            self.assertEqual(version, 'deadbeef00')
            css = (pub / 'bloxwap-font.css').read_text(encoding='utf-8')
            self.assertIn('BloxwapSans%5Bwght%5D.latin.woff2', css)
            self.assertTrue((var_dir / 'subsets/BloxwapSans[wght].latin-basic.woff2').is_file())

    def test_latin_basic_subsets_are_compact_and_valid(self):
        for family in ('sans', 'mono'):
            for _style, path in _faces(family, PUBLIC):
                basic_path = subset_path(path, 'latin-basic')
                self.assertTrue(basic_path.is_file(), basic_path)
                latin_path = subset_path(path, 'latin')
                self.assertLess(basic_path.stat().st_size, latin_path.stat().st_size)
                with TTFont(basic_path) as basic, TTFont(path, lazy=True) as full:
                    basic_cmap = set(basic.getBestCmap() or ())
                    expected = webfonts.latin_basic_subset(set(full.getBestCmap() or ()))
                    self.assertEqual(basic_cmap, expected)
                    self.assertIn(ord('A'), basic_cmap)
                    self.assertIn(ord('0'), basic_cmap)
                    self.assertIn(0x20AC, basic_cmap)  # Euro sign

    def test_block_index_rejects_out_of_range_codepoints(self):
        for bad in (-1, 0x110000, 2 ** 31, True):
            with self.assertRaises(ValueError):
                webfonts._block_index(bad)
        self.assertGreaterEqual(webfonts._block_index(0x41), 0)


if __name__ == '__main__':
    print('Shaping engine:', 'HarfBuzz' if hb else 'fontTools cmap/variable advances (no GPOS/GSUB validation)')
    unittest.main()
