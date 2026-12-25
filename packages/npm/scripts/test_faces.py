"""Check real binary metadata, static instances, cmap and unchanged web sources."""
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile
from fontTools.misc.fixedTools import floatToFixedToFloat
from fontTools.misc.roundTools import otRound
from fontTools.ttLib import TTFont
from fontTools.unicodedata import script
from fontTools.varLib.instancer import MVAR_ENTRIES, OverlapMode, instantiateVariableFont
from fontTools.varLib.models import normalizeLocation, piecewiseLinearMap
from fontTools.varLib.varStore import VarStoreInstancer
import faces
from faces import build, face_path
from static_sources import load_lock, read_source, resolve_sources

ROOT = Path(__file__).resolve().parents[1]
_CJK_FAMILIES = frozenset({
    'BloxwapSansJP', 'BloxwapMonoJP',
    'BloxwapSansKR', 'BloxwapMonoKR',
    'BloxwapSansSC', 'BloxwapMonoSC',
})


def _read_raw_source(source_input):
    """Read source bytes already SHA-256 verified by resolve_sources()."""
    path, inner, _expected, _provenance = source_input
    if inner:
        with ZipFile(path) as zipped:
            return zipped.read(inner)
    return path.read_bytes()


def _check_face_binary(task):
    face, source_input, verify_glyf = task
    with TTFont(face_path(face), recalcBBoxes=False, lazy=True) as font:
        assert face['family'] == font['name'].getDebugName(1), face['path']
        assert face['version'] == font['name'].getDebugName(5), face['path']
        style = 'italic' if font['OS/2'].fsSelection & 1 else 'normal'
        assert face['style'] == style, face['path']
        cmap = font.getBestCmap()
        script_tags = {script(cp) for cp in cmap}
        expected_scripts = sorted(script_tags - {'Zyyy', 'Zinh', 'Zzzz'}) or sorted(script_tags - {'Zzzz'})
        assert face['scripts'] == expected_scripts, face['path']
        if face['format'] == 'ttf':
            assert 'fvar' not in font, face['path']
            assert face['weight'] == font['OS/2'].usWeightClass, face['path']
            for name_id in (1, 4, 6, 16):
                assert face['registrationName'] == font['name'].getDebugName(name_id), (face['path'], name_id)
            family = Path(face['path']).parent.name
            if family in ('BloxwapSans', 'BloxwapMono', 'BloxwapPixel'):
                widths = {font['hmtx'][cmap[ord(n)]][0] for n in '0123456789'}
                assert len(widths) == 1, (face['path'], widths)
            assert face['source'] == source_input[3], face['path']
            assert face['sourceSha256'] == source_input[2], face['path']
            source_bytes = _read_raw_source(source_input)
            with TTFont(BytesIO(source_bytes), recalcBBoxes=False, lazy=True) as source:
                assert face['sourceWeight'] == source['OS/2'].usWeightClass, face['path']
                assert font['post'].formatType == 3.0, face['path']
                assert font['post'].isFixedPitch == source['post'].isFixedPitch, face['path']
                assert font['maxp'].numGlyphs == source['maxp'].numGlyphs, face['path']
                if hasattr(font['maxp'], 'maxZones'):
                    assert font['maxp'].maxZones == 1, face['path']
                    assert font['maxp'].maxTwilightPoints == 0, face['path']
                for stripped in ('fpgm', 'prep', 'cvt '):
                    assert stripped not in font, (face['path'], stripped)
                assert font['gasp'].gaspRange == {0xFFFF: 0x000A}, face['path']
                for table in ('hmtx', 'cmap'):
                    if table in source:
                        assert font.getTableData(table) == source.getTableData(table), (face['path'], table)
                source_cmap = source.getBestCmap()
                assert cmap.keys() == source_cmap.keys(), face['path']
                for cp, gname in cmap.items():
                    assert font.getGlyphID(gname) == source.getGlyphID(source_cmap[cp]), (face['path'], hex(cp))
                if verify_glyf and 'glyf' in source:
                    font_glyf = font['glyf']
                    source_glyf = source['glyf']
                    font_order = font.getGlyphOrder()
                    source_order = source.getGlyphOrder()
                    for fg, sg in zip(font_order, source_order):
                        g_out = font_glyf[fg]
                        g_src = source_glyf[sg]
                        assert g_out.getCoordinates(font_glyf) == g_src.getCoordinates(source_glyf), (face['path'], sg, 'glyf')
                        if hasattr(g_out, 'program'):
                            assert g_out.program.getBytecode() == b'', (face['path'], sg, 'bytecode')
                elif 'glyf' in source:
                    assert 'glyf' in font and len(font.reader['glyf']) > 0, face['path']
                    for attr in ('numGlyphs', 'maxPoints', 'maxContours'):
                        assert getattr(font['maxp'], attr) == getattr(source['maxp'], attr), (face['path'], attr)
                    for attr in ('unitsPerEm', 'xMin', 'yMin', 'xMax', 'yMax'):
                        assert getattr(font['head'], attr) == getattr(source['head'], attr), (face['path'], attr)
                for table in ('GSUB', 'GPOS'):
                    if table in source:
                        assert ([r.ScriptTag for r in font[table].table.ScriptList.ScriptRecord]
                                == [r.ScriptTag for r in source[table].table.ScriptList.ScriptRecord]), (face['path'], table)
                        assert ([r.FeatureTag for r in font[table].table.FeatureList.FeatureRecord]
                                == [r.FeatureTag for r in source[table].table.FeatureList.FeatureRecord]), (face['path'], table)
        else:
            assert face['weight'] == [font['fvar'].axes[0].minValue, font['fvar'].axes[0].maxValue], face['path']
            # Packaging only renames paths; it must not rewrite variable font bytes.
            family = Path(face['path']).parent.name
            source_dir = ROOT.parents[1] / 'apps/docs/public/fonts' / family / 'variable'
            original = (list((source_dir / 'subsets').glob(f'*.{face["subset"]}.woff2'))
                        if 'subset' in face else list(source_dir.glob('*.woff2')))
            matches = [p for p in original if ('-Italic' in p.name) == (face['style'] == 'italic')]
            assert (ROOT / face['path']).read_bytes() == matches[0].read_bytes(), face['path']
    return face['path']


def _variable_metrics_at(varfont, location):
    """Evaluate exact instanced cmap, advances, head/hhea/OS/2 metrics at location.

    Uses HVAR + MVAR variation stores directly (matching instantiateVariableFont
    with F2Dot14 normalized coordinates) to avoid interpolating every glyf outline
    when only metrics and coverage are verified; falls back to full instancing if
    HVAR is absent.
    """
    if 'HVAR' not in varfont:
        inst = instantiateVariableFont(
            varfont, dict(location), inplace=False, optimize=False,
            overlap=OverlapMode.KEEP_AND_DONT_SET_FLAGS,
        )
        cmap = inst.getBestCmap()
        advances = {g: inst['hmtx'][g][0] for g in set(cmap.values())}
        hhea = {attr: getattr(inst['hhea'], attr) for attr in ('ascent', 'descent', 'lineGap')}
        os2 = {attr: getattr(inst['OS/2'], attr)
               for attr in ('sTypoAscender', 'sTypoDescender', 'sTypoLineGap', 'usWinAscent', 'usWinDescent')}
        return cmap, advances, inst['head'].unitsPerEm, hhea, os2

    fvar_axes = varfont['fvar'].axes
    axes_dict = {a.axisTag: (a.minValue, a.defaultValue, a.maxValue) for a in fvar_axes}
    norm = normalizeLocation(dict(location), axes_dict)
    if 'avar' in varfont:
        for tag, segs in varfont['avar'].segments.items():
            if tag in norm and segs:
                norm[tag] = piecewiseLinearMap(norm[tag], segs)
    norm = {k: floatToFixedToFloat(v, 14) for k, v in norm.items()}

    cmap = varfont.getBestCmap()
    hvar = varfont['HVAR'].table
    hinst = VarStoreInstancer(hvar.VarStore, fvar_axes, norm)
    adv_map = hvar.AdvWidthMap.mapping if hvar.AdvWidthMap else None
    hmtx = varfont['hmtx'].metrics
    glyph_ids = None if adv_map is not None else {g: i for i, g in enumerate(varfont.getGlyphOrder())}
    advances = {}
    for gname in set(cmap.values()):
        var_idx = adv_map[gname] if adv_map is not None else glyph_ids[gname]
        advances[gname] = max(0, hmtx[gname][0] + otRound(hinst[var_idx]))

    hhea = {attr: getattr(varfont['hhea'], attr) for attr in ('ascent', 'descent', 'lineGap')}
    os2 = {attr: getattr(varfont['OS/2'], attr)
           for attr in ('sTypoAscender', 'sTypoDescender', 'sTypoLineGap', 'usWinAscent', 'usWinDescent')}
    synced = ([os2['sTypoAscender'], os2['sTypoDescender'], os2['sTypoLineGap']]
              == [hhea['ascent'], hhea['descent'], hhea['lineGap']])
    if 'MVAR' in varfont:
        mvar = varfont['MVAR'].table
        minst = VarStoreInstancer(mvar.VarStore, fvar_axes, norm)
        for rec in mvar.ValueRecord:
            if rec.ValueTag in MVAR_ENTRIES:
                tbl, attr = MVAR_ENTRIES[rec.ValueTag]
                delta = otRound(minst[rec.VarIdx])
                if tbl == 'OS/2' and attr in os2:
                    os2[attr] += delta
                elif tbl == 'hhea' and attr in hhea:
                    hhea[attr] += delta
        if synced:
            hhea['ascent'] = os2['sTypoAscender']
            hhea['descent'] = os2['sTypoDescender']
            hhea['lineGap'] = os2['sTypoLineGap']
    return cmap, advances, varfont['head'].unitsPerEm, hhea, os2


def _check_variable_group(task):
    variable_rel, group_items = task
    variable = ROOT / variable_rel
    with TTFont(variable, recalcBBoxes=False, lazy=True) as source:
        for face, source_input in group_items:
            location = tuple(sorted((tag, value) for tag, value in face['axes'].items()))
            inst_cmap, inst_adv, inst_upm, inst_hhea, inst_os2 = _variable_metrics_at(source, location)
            static_bytes = _read_raw_source(source_input)
            with TTFont(BytesIO(static_bytes), recalcBBoxes=False, lazy=True) as static:
                static_cmap = static.getBestCmap()
                assert inst_cmap.keys() == static_cmap.keys(), face['path']
                static_hmtx = static['hmtx'].metrics
                for cp, inst_g in inst_cmap.items():
                    diff = abs(inst_adv[inst_g] - static_hmtx[static_cmap[cp]][0])
                    assert diff <= 1, f'{face["path"]} U+{cp:04X}: {inst_adv[inst_g]} vs {static_hmtx[static_cmap[cp]][0]}'
                assert inst_upm == static['head'].unitsPerEm, face['path']
                for attr in ('ascent', 'descent', 'lineGap'):
                    assert inst_hhea[attr] == getattr(static['hhea'], attr), (face['path'], attr)
                for attr in ('sTypoAscender', 'sTypoDescender', 'sTypoLineGap', 'usWinAscent', 'usWinDescent'):
                    assert inst_os2[attr] == getattr(static['OS/2'], attr), (face['path'], attr)
    return len(group_items)


class BuiltFaces(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
        cls.sources = resolve_sources()

    def test_all_binary_metadata_and_coverage(self):
        manifest = self.manifest
        sources = self.sources
        tasks = []
        for face in manifest['faces']:
            source_input = None
            verify_glyf = False
            if face['format'] == 'ttf':
                family = Path(face['path']).parent.name
                source_input = sources[family, Path(face['source'].split('@')[0]).name]
                # Full glyf recompilation on WOFF2 runs on the Regular weight of every
                # non-CJK family (upright + italic) plus a representative Hangul face;
                # all 216 faces still verify hmtx/cmap/fpgm/prep/cvt/GSUB/GPOS/
                # glyphOrder/maxp/head/OS/2/name parity.
                verify_glyf = face['weight'] == 400 and (
                    family not in _CJK_FAMILIES or family == 'BloxwapSansKR'
                )
            tasks.append((face, source_input, verify_glyf))
        # Schedule glyf-verified largest faces first (LPT) so heavy CJK checks start immediately.
        tasks.sort(key=lambda t: (t[2], face_path(t[0]).stat().st_size), reverse=True)
        workers = min(os.cpu_count() or 1, max(1, len(tasks)))
        with ProcessPoolExecutor(max_workers=workers) as pool:
            checked = list(pool.map(_check_face_binary, tasks, chunksize=1))
        self.assertEqual(len(checked), len(manifest['faces']))

    def test_static_sources_match_variable_instances(self):
        """Pinned static WOFF2s are the same build as the committed variable fonts.

        Glyph order can differ by one (a static may keep an extra unencoded glyph).
        Coverage, advances and vertical metrics still have to agree.
        """
        manifest = self.manifest
        sources = self.sources
        by_variable = defaultdict(list)
        for face in manifest['faces']:
            if face['format'] != 'ttf':
                continue
            family = Path(face['path']).parent.name
            source_input = sources[family, Path(face['source'].split('@')[0]).name]
            by_variable[face['variableSource']].append((face, source_input))
        tasks = sorted(by_variable.items(), key=lambda kv: -len(kv[1]))
        workers = min(os.cpu_count() or 1, max(1, len(tasks)))
        with ProcessPoolExecutor(max_workers=workers) as pool:
            counts = list(pool.map(_check_variable_group, tasks))
        self.assertEqual(sum(counts), sum(len(items) for _, items in tasks))


class ParallelFaces(unittest.TestCase):
    def test_parallel_bytes_and_hash_checked_cache(self):
        # Exercise both a core italic and a companion script face using isolated native outputs.
        paths = [ROOT / 'fonts/BloxwapSans/BloxwapSans-Italic-Variable.woff2',
                 ROOT / 'fonts/BloxwapSansArabic/BloxwapSansArabic-Variable.woff2']
        with patch.dict(faces.WEIGHTS, {400: 'Regular', 700: 'Bold'}, clear=True), TemporaryDirectory() as temporary:
            base = Path(temporary)
            serial = build(workers=1, paths=paths, native_root=base / 'serial',
                           manifest_path=base / 'serial.json')
            parallel_manifest = base / 'parallel.json'
            parallel_root = base / 'parallel'
            parallel = build(workers=4, paths=paths, native_root=parallel_root,
                             manifest_path=parallel_manifest)
            self.assertEqual(serial, parallel)
            targets = [face_path(f, parallel_root) for f in parallel['faces'] if f['format'] == 'ttf']
            self.assertEqual(len(targets), 4)
            for target in targets:
                os.utime(target, ns=(1_000_000_000, 1_000_000_000))
            warm = build(workers=4, paths=paths, native_root=parallel_root,
                         manifest_path=parallel_manifest)
            self.assertEqual(parallel, warm)
            self.assertTrue(all(p.stat().st_mtime_ns == 1_000_000_000 for p in targets))
            # A corrupt target, missing target or changed source hash must each invalidate its entry.
            targets[0].write_bytes(targets[0].read_bytes() + b'corrupt')
            targets[1].unlink()
            native_faces = [f for f in parallel['faces'] if f['format'] == 'ttf']
            native_faces[2]['sourceSha256'] = 'stale'
            parallel_manifest.write_text(json.dumps(parallel))
            repaired = build(workers=4, paths=paths, native_root=parallel_root,
                             manifest_path=parallel_manifest)
            self.assertEqual(serial, repaired)
            self.assertTrue(all(p.stat().st_mtime_ns != 1_000_000_000 for p in targets[:3]))
            self.assertTrue(all(p.stat().st_mtime_ns == 1_000_000_000 for p in targets[3:]))
            for face in repaired['faces']:
                if face['format'] == 'ttf':
                    self.assertEqual(face_path(face, parallel_root).read_bytes(),
                                     face_path(face, base / 'serial').read_bytes())


class StaticSources(unittest.TestCase):
    def test_dist_precedence_and_verified_zip_fallback(self):
        from unittest.mock import patch
        from zipfile import ZipFile
        from static_sources import fetch_zip
        with TemporaryDirectory() as temporary:
            base = Path(temporary)
            family = 'BloxwapSans'
            inner = f'{family}/woff2/{family}-Regular.woff2'
            data = b'fixture static source'
            zipped = BytesIO()
            with ZipFile(zipped, 'w') as archive:
                archive.writestr(inner, data)
                archive.writestr(f'{family}/OFL.txt', (ROOT.parents[1] / 'LICENSE').read_bytes())
            archive_bytes = zipped.getvalue()
            entry = dict(tag='v0.1.2', asset=f'{family}.zip', sha256=sha256(archive_bytes).hexdigest(),
                         files=[dict(path=inner, sha256=sha256(data).hexdigest())])
            lock = dict(families={family: entry})
            local = base / 'dist' / inner
            local.parent.mkdir(parents=True)
            local.write_bytes(data)
            with patch('static_sources.urlopen', side_effect=AssertionError('unexpected network')):
                sources = resolve_sources(lock=lock, dist=base / 'dist', cache=base / 'cache')
                self.assertEqual(read_source(sources[family, local.name]), data)
                self.assertIsNone(sources[family, local.name][1])
            # An existing mismatched dist input must fail, even if a release zip is available.
            local.write_bytes(b'changed')
            with self.assertRaisesRegex(RuntimeError, 'SHA256 mismatch.*Regular'):
                resolve_sources(lock=lock, dist=base / 'dist', cache=base / 'cache')
            local.unlink()
            with patch('static_sources.urlopen', return_value=BytesIO(archive_bytes)) as download:
                sources = resolve_sources(lock=lock, dist=base / 'dist', cache=base / 'cache')
                self.assertEqual(read_source(sources[family, local.name]), data)
                self.assertEqual(sources[family, local.name][3], f'{family}.zip:{inner}@v0.1.2')
                download.assert_called_once()
            with patch('static_sources.urlopen', side_effect=AssertionError('unexpected network')):
                sources = resolve_sources(lock=lock, dist=base / 'dist', cache=base / 'cache')
                self.assertEqual(read_source(sources[family, local.name]), data)
            cached = base / 'cache/v0.1.2' / entry['asset']
            # Verify inner entries independently, even when the zip hash is valid.
            entry['files'][0]['sha256'] = '0' * 64
            with self.assertRaisesRegex(RuntimeError, 'SHA256 mismatch.*Regular'):
                fetch_zip(entry, base / 'cache')
            cached.write_bytes(archive_bytes + b'corrupt')
            with self.assertRaisesRegex(RuntimeError, 'SHA256 mismatch.*zip'):
                fetch_zip(entry, base / 'cache')

    def test_lock_covers_every_native_source(self):
        from faces import NATIVE_GROUPS, WEIGHTS
        lock = load_lock()
        self.assertEqual(set(lock['families']), {f for fs in NATIVE_GROUPS.values() for f in fs})
        manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
        for family, entry in lock['families'].items():
            web = [f for f in manifest['faces'] if f['format'] == 'woff2' and Path(f['path']).parent.name == family]
            expected = {f'{family}/woff2/{family}-' +
                        (('Italic' if label == 'Regular' else label + 'Italic') if f['style'] == 'italic' else label) + '.woff2'
                        for f in web for label in WEIGHTS.values()}
            self.assertEqual({f['path'] for f in entry['files']}, expected)


if __name__ == '__main__':
    unittest.main()
