"""Fast unit tests for verify_release.py, static_sources.py, and faces.py."""
from io import BytesIO
import json
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import faces  # noqa: E402
import static_sources  # noqa: E402
import verify_release  # noqa: E402

WEIGHT_LABELS = ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black']


def make_zip(entries):
    buf = BytesIO()
    with ZipFile(buf, 'w') as zf:
        for name, data in entries:
            zf.writestr(name, data)
    return buf.getvalue()


def build_release_fixture(base: Path, license_bytes: bytes):
    """Create a minimal 3-core-family release directory + lockfile matching verify_release.py."""
    release_dir = base / 'release'
    release_dir.mkdir(parents=True)
    families = {}
    bundle_entries = [('Bloxwap-Fonts/', b''), ('Bloxwap-Fonts/OFL.txt', license_bytes)]
    for fam in ('BloxwapSans', 'BloxwapMono', 'BloxwapPixel'):
        payload = f'font-data-{fam}'.encode()
        inner = f'{fam}/woff2/{fam}-Regular.woff2'
        fam_zip_bytes = make_zip([
            (f'{fam}/', b''),
            (f'{fam}/OFL.txt', license_bytes),
            (inner, payload),
        ])
        (release_dir / f'{fam}.zip').write_bytes(fam_zip_bytes)
        bundle_entries.append((f'Bloxwap-Fonts/{inner}', payload))
        families[fam] = dict(
            tag='v0.3.0',
            asset=f'{fam}.zip',
            sha256=static_sources.sha256(fam_zip_bytes),
            files=[dict(path=inner, sha256=static_sources.sha256(payload))],
        )
    (release_dir / 'Bloxwap-Fonts.zip').write_bytes(make_zip(bundle_entries))
    lock = dict(schemaVersion=1, license='OFL-1.1', families=families)
    return release_dir, lock


class VerifyReleaseTests(unittest.TestCase):
    def test_valid_release_and_cli_entrypoint(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            lic = b'SIL OFL 1.1 test license\n'
            (base / 'LICENSE').write_bytes(lic)
            release_dir, lock = build_release_fixture(base, lic)
            with patch.object(verify_release, 'load_lock', return_value=lock), \
                 patch.object(verify_release, 'REPO', base):
                verify_release.check(release_dir)

            # Exercise CLI __main__ path via runpy with patched load_lock & REPO.
            with patch.object(static_sources, 'load_lock', return_value=lock), \
                 patch.object(static_sources, 'REPO', base), \
                 patch.object(sys, 'argv', [str(SCRIPTS_DIR / 'verify_release.py'), str(release_dir)]):
                runpy.run_path(str(SCRIPTS_DIR / 'verify_release.py'), run_name='__main__')

    def test_rejects_missing_or_extra_release_zips(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            lic = b'SIL OFL 1.1\n'
            (base / 'LICENSE').write_bytes(lic)
            release_dir, lock = build_release_fixture(base, lic)
            (release_dir / 'Extra.zip').write_bytes(make_zip([]))
            with patch.object(verify_release, 'load_lock', return_value=lock), \
                 patch.object(verify_release, 'REPO', base):
                with self.assertRaisesRegex(RuntimeError, 'exactly the pinned family ZIPs'):
                    verify_release.check(release_dir)

    def test_rejects_corrupt_family_zip(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            lic = b'SIL OFL 1.1\n'
            (base / 'LICENSE').write_bytes(lic)
            release_dir, lock = build_release_fixture(base, lic)
            (release_dir / 'BloxwapSans.zip').write_bytes(b'corrupted')
            with patch.object(verify_release, 'load_lock', return_value=lock), \
                 patch.object(verify_release, 'REPO', base):
                with self.assertRaisesRegex(RuntimeError, 'SHA256 mismatch'):
                    verify_release.check(release_dir)

    def test_rejects_core_bundle_inventory_and_content_mismatch(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            lic = b'SIL OFL 1.1\n'
            (base / 'LICENSE').write_bytes(lic)
            release_dir, lock = build_release_fixture(base, lic)

            # Missing entry in Bloxwap-Fonts.zip -> inventory mismatch.
            (release_dir / 'Bloxwap-Fonts.zip').write_bytes(make_zip([
                ('Bloxwap-Fonts/OFL.txt', lic),
            ]))
            with patch.object(verify_release, 'load_lock', return_value=lock), \
                 patch.object(verify_release, 'REPO', base):
                with self.assertRaisesRegex(RuntimeError, 'Core bundle inventory differs'):
                    verify_release.check(release_dir)

            # Same inventory names, different bytes -> content mismatch.
            (release_dir / 'Bloxwap-Fonts.zip').write_bytes(make_zip([
                ('Bloxwap-Fonts/OFL.txt', lic),
                ('Bloxwap-Fonts/BloxwapSans/woff2/BloxwapSans-Regular.woff2', b'tampered'),
                ('Bloxwap-Fonts/BloxwapMono/woff2/BloxwapMono-Regular.woff2', b'font-data-BloxwapMono'),
                ('Bloxwap-Fonts/BloxwapPixel/woff2/BloxwapPixel-Regular.woff2', b'font-data-BloxwapPixel'),
            ]))
            with patch.object(verify_release, 'load_lock', return_value=lock), \
                 patch.object(verify_release, 'REPO', base):
                with self.assertRaisesRegex(RuntimeError, 'Core bundle differs from pinned family'):
                    verify_release.check(release_dir)


class StaticSourcesUnitTests(unittest.TestCase):
    def test_load_lock_validates_schema_and_license(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / 'lock.json'
            path.write_text(json.dumps(dict(schemaVersion=1, license='OFL-1.1', families={})))
            self.assertEqual(static_sources.load_lock(path)['schemaVersion'], 1)

            path.write_text(json.dumps(dict(schemaVersion=2, license='OFL-1.1', families={})))
            with self.assertRaisesRegex(RuntimeError, 'Unsupported static source lock'):
                static_sources.load_lock(path)

            path.write_text(json.dumps(dict(schemaVersion=1, license='MIT', families={})))
            with self.assertRaisesRegex(RuntimeError, 'Unsupported static source lock'):
                static_sources.load_lock(path)

            for raw in ('{}', '[]', 'null', '{corrupt'):
                path.write_text(raw)
                with self.assertRaises(RuntimeError):
                    static_sources.load_lock(path)

    def test_lock_sources_success_and_error_paths(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            lic = b'SIL OFL 1.1\n'
            (base / 'LICENSE').write_bytes(lic)
            pub_fonts = base / 'apps/docs/public/fonts'
            downloads = base / 'downloads'
            downloads.mkdir(parents=True)
            out_lock = base / 'static-sources.json'

            # Invalid tag rejected before touching filesystem (including '..' and non-ASCII).
            for bad_tag in ('invalid-tag', 'v..', 'v0.1..2', 'v0.1α'):
                with self.assertRaisesRegex(ValueError, 'Invalid release tag'):
                    static_sources.lock_sources(bad_tag, downloads=downloads, output=out_lock)

            # Empty public/fonts directory -> No font families found.
            pub_fonts.mkdir(parents=True)
            (pub_fonts / 'README.txt').write_text('not a dir')
            with patch.object(static_sources, 'REPO', base):
                with self.assertRaisesRegex(RuntimeError, 'No font families found'):
                    static_sources.lock_sources('v0.3.0', downloads=downloads, output=out_lock)

            # Populate one family with upright + italic variable WOFF2s.
            fam = 'BloxwapSans'
            var_dir = pub_fonts / fam / 'variable'
            var_dir.mkdir(parents=True)
            (var_dir / f'{fam}[wght].woff2').write_bytes(b'var-upright')
            (var_dir / f'{fam}-Italic[wght].woff2').write_bytes(b'var-italic')

            entries = [(f'{fam}/OFL.txt', lic)]
            for label in WEIGHT_LABELS:
                entries.append((f'{fam}/woff2/{fam}-{label}.woff2', f'up-{label}'.encode()))
                ital = 'Italic' if label == 'Regular' else f'{label}Italic'
                entries.append((f'{fam}/woff2/{fam}-{ital}.woff2', f'it-{label}'.encode()))
            (downloads / f'{fam}.zip').write_bytes(make_zip(entries))

            with patch.object(static_sources, 'REPO', base):
                locked = static_sources.lock_sources('v0.3.0', downloads=downloads, output=out_lock)
                self.assertEqual(locked['schemaVersion'], 1)
                self.assertEqual(len(locked['families'][fam]['files']), 18)
                self.assertEqual(set(locked['families'][fam]['variableFiles']),
                                 {f'{fam}[wght].woff2', f'{fam}-Italic[wght].woff2'})

                # Wrong OFL.txt rejected.
                (downloads / f'{fam}.zip').write_bytes(make_zip([(f'{fam}/OFL.txt', b'wrong')]))
                with self.assertRaisesRegex(RuntimeError, 'must carry the repository OFL license'):
                    static_sources.lock_sources('v0.3.0', downloads=downloads, output=out_lock)

                # Incomplete static WOFF2 list rejected.
                (downloads / f'{fam}.zip').write_bytes(make_zip([
                    (f'{fam}/OFL.txt', lic),
                    (f'{fam}/woff2/{fam}-Regular.woff2', b'only-one'),
                ]))
                with self.assertRaisesRegex(RuntimeError, 'Incomplete, unexpected or duplicate'):
                    static_sources.lock_sources('v0.3.0', downloads=downloads, output=out_lock)

    def test_fetch_zip_validation_network_error_and_license_check(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            lic = b'SIL OFL 1.1\n'
            (base / 'LICENSE').write_bytes(lic)
            cache = base / 'cache'

            # Invalid tag or asset name rejected.
            bad_entry = dict(tag='bad/tag', asset='BloxwapSans.zip', sha256='0' * 64, files=[])
            with self.assertRaisesRegex(RuntimeError, 'Invalid locked release source'):
                static_sources.fetch_zip(bad_entry, cache=cache)

            bad_asset = dict(tag='v0.3.0', asset='../escape.zip', sha256='0' * 64, files=[])
            with self.assertRaisesRegex(RuntimeError, 'Invalid locked release source'):
                static_sources.fetch_zip(bad_asset, cache=cache)

            # Network OSError wrapped cleanly.
            good_entry = dict(tag='v0.3.0', asset='BloxwapSans.zip', sha256='0' * 64, files=[])
            with patch.object(static_sources, 'urlopen', side_effect=OSError('offline')):
                with self.assertRaisesRegex(RuntimeError, 'Cannot fetch .*offline'):
                    static_sources.fetch_zip(good_entry, cache=cache)

            # Wrong license inside downloaded zip rejected.
            payload = b'woff2-bytes'
            inner = 'BloxwapSans/woff2/BloxwapSans-Regular.woff2'
            bad_lic_zip = make_zip([(inner, payload), ('BloxwapSans/OFL.txt', b'wrong')])
            entry = dict(
                tag='v0.3.0',
                asset='BloxwapSans.zip',
                sha256=static_sources.sha256(bad_lic_zip),
                files=[dict(path=inner, sha256=static_sources.sha256(payload))],
            )
            with patch.object(static_sources, 'REPO', base), \
                 patch.object(static_sources, 'urlopen', return_value=BytesIO(bad_lic_zip)):
                with self.assertRaisesRegex(RuntimeError, 'must carry the repository OFL license'):
                    static_sources.fetch_zip(entry, cache=cache)

            # Path traversal rejected BEFORE checking disk even if the escaped target exists.
            escaped = base / 'escaped.zip'
            escaped.write_bytes(b'outside-cache')
            traversal_entry = dict(
                tag='v0.3.0',
                asset='../../escaped.zip',
                sha256=static_sources.sha256(b'outside-cache'),
                files=[],
            )
            with self.assertRaisesRegex(RuntimeError, 'Invalid locked release source'):
                static_sources.fetch_zip(traversal_entry, cache=cache)

            traversal_tag = dict(
                tag='v0.3.0/../../',
                asset='escaped.zip',
                sha256=static_sources.sha256(b'outside-cache'),
                files=[],
            )
            with self.assertRaisesRegex(RuntimeError, 'Invalid locked release source'):
                static_sources.fetch_zip(traversal_tag, cache=cache)

            # Oversized network response rejected before hashing/caching.
            with patch.object(static_sources, 'MAX_ZIP_BYTES', 16), \
                 patch.object(static_sources, 'urlopen', return_value=BytesIO(b'x' * 32)):
                with self.assertRaisesRegex(RuntimeError, 'exceeds 16 bytes'):
                    static_sources.fetch_zip(good_entry, cache=cache)

            # Temp file is unlinked if atomic replace fails.
            good_zip = make_zip([(inner, payload), ('BloxwapSans/OFL.txt', lic)])
            good_zip_entry = dict(
                tag='v0.3.0',
                asset='BloxwapSans.zip',
                sha256=static_sources.sha256(good_zip),
                files=[dict(path=inner, sha256=static_sources.sha256(payload))],
            )
            with patch.object(static_sources, 'REPO', base), \
                 patch.object(static_sources, 'urlopen', return_value=BytesIO(good_zip)), \
                 patch.object(Path, 'replace', side_effect=OSError('disk full')):
                with self.assertRaisesRegex(OSError, 'disk full'):
                    static_sources.fetch_zip(good_zip_entry, cache=cache)
            self.assertEqual(list((cache / 'v0.3.0').iterdir()), [])

            # Corrupt ZIP bytes and missing OFL.txt/member raise RuntimeError (not BadZipFile/KeyError).
            bad_bytes = b'not-a-zip'
            bad_zip_entry = dict(
                tag='v0.3.0', asset='BloxwapSans.zip',
                sha256=static_sources.sha256(bad_bytes), files=[],
            )
            with patch.object(static_sources, 'urlopen', return_value=BytesIO(bad_bytes)):
                with self.assertRaisesRegex(RuntimeError, 'Invalid release archive'):
                    static_sources.fetch_zip(bad_zip_entry, cache=base / 'cache-bad-zip')

            no_ofl_zip = make_zip([(inner, payload)])
            no_ofl_entry = dict(
                tag='v0.3.0', asset='BloxwapSans.zip',
                sha256=static_sources.sha256(no_ofl_zip),
                files=[dict(path=inner, sha256=static_sources.sha256(payload))],
            )
            with patch.object(static_sources, 'REPO', base), \
                 patch.object(static_sources, 'urlopen', return_value=BytesIO(no_ofl_zip)):
                with self.assertRaisesRegex(RuntimeError, 'Invalid release archive'):
                    static_sources.fetch_zip(no_ofl_entry, cache=base / 'cache-no-ofl')

    def test_resolve_sources_rejects_path_traversal_outside_dist(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            secret = base / 'secret.bin'
            secret.write_bytes(b'SECRET_BYTES')
            dist = base / 'dist'
            dist.mkdir()
            for bad_path in ('../secret.bin', str(secret), 'BloxwapSans/../../secret.bin', 'a\\b.woff2', ''):
                lock = dict(
                    schemaVersion=1,
                    license='OFL-1.1',
                    families=dict(
                        BloxwapSans=dict(
                            tag='v0.4.0',
                            asset='BloxwapSans.zip',
                            sha256='0' * 64,
                            files=[dict(path=bad_path, sha256=static_sources.sha256(b'SECRET_BYTES'))],
                        ),
                    ),
                )
                with self.assertRaisesRegex(RuntimeError, 'Invalid BloxwapSans static source path'):
                    static_sources.resolve_sources(['BloxwapSans'], lock=lock, dist=dist)

    def test_resolve_sources_verify_vars_and_multifamily_threads(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            dist = base / 'dist'
            fams = {}
            for fam in ('BloxwapSans', 'BloxwapMono'):
                var_dir = base / 'apps/docs/public/fonts' / fam / 'variable'
                var_dir.mkdir(parents=True)
                var_bytes = f'var-{fam}'.encode()
                (var_dir / f'{fam}[wght].woff2').write_bytes(var_bytes)

                inner = f'{fam}/woff2/{fam}-Regular.woff2'
                static_bytes = f'static-{fam}'.encode()
                (dist / inner).parent.mkdir(parents=True)
                (dist / inner).write_bytes(static_bytes)
                fams[fam] = dict(
                    tag='v0.3.0',
                    asset=f'{fam}.zip',
                    sha256='0' * 64,
                    files=[dict(path=inner, sha256=static_sources.sha256(static_bytes))],
                    variableFiles={f'{fam}[wght].woff2': static_sources.sha256(var_bytes)},
                )
            lock_path = base / 'static-sources.json'
            lock_data = dict(schemaVersion=1, license='OFL-1.1', families=fams)
            lock_path.write_text(json.dumps(lock_data))

            # Multi-family resolution with verify_vars=True (lock=None loads via load_lock()).
            orig_load_lock = static_sources.load_lock
            with patch.object(static_sources, 'REPO', base), \
                 patch.object(static_sources, 'load_lock', side_effect=lambda: orig_load_lock(lock_path)):
                resolved = static_sources.resolve_sources(dist=dist)
                self.assertEqual(len(resolved), 2)

                # Missing variableFiles triggers guard.
                bad_lock = json.loads(json.dumps(lock_data))
                del bad_lock['families']['BloxwapSans']['variableFiles']
                lock_path.write_text(json.dumps(bad_lock))
                with self.assertRaisesRegex(RuntimeError, 'missing variable source pins'):
                    static_sources.resolve_sources(families=['BloxwapSans'], dist=dist)

                # Changed variable inventory triggers guard.
                lock_path.write_text(json.dumps(lock_data))
                extra_var = base / 'apps/docs/public/fonts/BloxwapSans/variable/Extra.woff2'
                extra_var.write_bytes(b'extra')
                with self.assertRaisesRegex(RuntimeError, 'variable source inventory changed'):
                    static_sources.resolve_sources(families=['BloxwapSans'], dist=dist)
                extra_var.unlink()

    def test_cli_main_lock_fetch_verify(self):
        with patch.object(static_sources, 'lock_sources') as mock_lock:
            with patch.object(sys, 'argv', ['static_sources.py', 'lock', '--tag', 'v0.3.0']):
                static_sources.main()
            mock_lock.assert_called_once()

        with patch.object(static_sources, 'resolve_sources', return_value={('a', 'b'): ()}) as mock_res:
            for cmd in ('fetch', 'verify'):
                with patch.object(sys, 'argv', ['static_sources.py', cmd, '--family', 'BloxwapSans']):
                    static_sources.main()
            self.assertEqual(mock_res.call_count, 2)

        # Exercise __main__ guard of static_sources.py without live disk/network verification.
        empty_lock = dict(schemaVersion=1, license='OFL-1.1', families={})
        with patch.object(json, 'loads', return_value=empty_lock), \
             patch.object(sys, 'argv', [str(SCRIPTS_DIR / 'static_sources.py'), 'verify']):
            runpy.run_path(str(SCRIPTS_DIR / 'static_sources.py'), run_name='__main__')


class FacesEdgeCaseTests(unittest.TestCase):
    def test_face_path_and_version_guard(self):
        self.assertEqual(
            faces.face_path({'format': 'woff2', 'path': 'fonts/BloxwapSans/BloxwapSans-Variable.woff2'}),
            faces.ROOT / 'fonts/BloxwapSans/BloxwapSans-Variable.woff2',
        )
        custom_native = Path('/tmp/native-test')
        self.assertEqual(
            faces.face_path({'format': 'ttf', 'path': 'native/BloxwapSans/BloxwapSans-Regular.ttf'}, custom_native),
            custom_native / 'BloxwapSans/BloxwapSans-Regular.ttf',
        )
        for bad_face in (
            {'format': 'woff2', 'path': '../../../../etc/passwd'},
            {'format': 'woff2', 'path': '/etc/passwd'},
            {'format': 'ttf', 'path': 'native/../../../../etc/passwd'},
            {'format': 'ttf', 'path': '/etc/passwd'},
            {'format': 'ttf', 'path': 'native/'},
        ):
            with self.assertRaises(RuntimeError):
                faces.face_path(bad_face, custom_native)
        with patch.object(faces.fontTools, '__version__', '0.0.0'):
            with self.assertRaisesRegex(RuntimeError, 'fonttools\\[woff,unicode\\]==4\\.66\\.1'):
                faces.build()

    def test_web_face_subset_and_cache_hit(self):
        subset_path = faces.ROOT / 'fonts/BloxwapSans/BloxwapSans-Variable.latin.woff2'
        result = faces.web_face((subset_path, None))
        self.assertEqual(result['subset'], 'latin')
        self.assertEqual(result['format'], 'woff2')
        # Direct cache hit returns identical dict without reopening TTFont.
        with patch.object(faces, 'TTFont', side_effect=AssertionError('should use cache')):
            self.assertIs(faces.web_face((subset_path, result)), result)

    def test_native_face_rejects_variable_static_source_and_returns_cache_hit(self):
        # A variable WOFF2 passed as a static source must fail the 'fvar' guard.
        var_path = faces.ROOT / 'fonts/BloxwapSans/BloxwapSans-Variable.woff2'
        var_bytes = var_path.read_bytes()
        var_sha = static_sources.sha256(var_bytes)
        web = faces.web_face((var_path, None))
        with TemporaryDirectory() as tmp:
            native_root = Path(tmp)
            sources = {
                ('BloxwapSans', 'BloxwapSans-Regular.woff2'): (var_path, None, var_sha, 'BloxwapSans.zip:bad@v0.3.0'),
            }
            with self.assertRaisesRegex(RuntimeError, 'Expected pinned static TrueType source'):
                faces.native_face((web, 400, 'Regular', None, native_root, sources))

            # Direct cache-hit check inside native_face().
            target = native_root / 'BloxwapSans/BloxwapSans-Regular.ttf'
            target.parent.mkdir(parents=True)
            target.write_bytes(b'cached-ttf')
            cached_entry = dict(
                packageVersion=faces.VERSION,
                path='native/BloxwapSans/BloxwapSans-Regular.ttf',
                package='@bloxwap/font',
                registrationName='BloxwapSans-Regular',
                source='BloxwapSans.zip:bad@v0.3.0',
                sourceSha256=var_sha,
                variableSource=web['path'],
                variableSourceSha256=web['sha256'],
                generation='decode-static-woff2-and-register',
                sha256=faces.digest(target),
            )
            with patch.object(faces, 'TTFont', side_effect=AssertionError('should use cache')):
                self.assertIs(
                    faces.native_face((web, 400, 'Regular', cached_entry, native_root, sources)),
                    cached_entry,
                )

    def test_build_skips_subsets_for_native_and_handles_stale_manifest(self):
        subset_path = faces.ROOT / 'fonts/BloxwapSans/BloxwapSans-Variable.latin.woff2'
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            manifest_path = base / 'manifest.json'
            # Stale manifest with old generator version is ignored cleanly.
            manifest_path.write_text(json.dumps(dict(version='0.0.0', generator='old', faces=[])), encoding='utf-8')
            with patch.object(faces, 'resolve_sources', return_value={}):
                result = faces.build(workers=1, paths=[subset_path], native_root=base / 'native', manifest_path=manifest_path)
            self.assertEqual(len(result['faces']), 1)
            self.assertEqual(result['faces'][0]['subset'], 'latin')

            # Corrupt manifest JSON is ignored as a cache miss rather than crashing.
            manifest_path.write_text('{corrupt', encoding='utf-8')
            with patch.object(faces, 'resolve_sources', return_value={}):
                recovered = faces.build(workers=1, paths=[subset_path], native_root=base / 'native', manifest_path=manifest_path)
            self.assertEqual(len(recovered['faces']), 1)

            for bad_workers in (0, -1, True):
                with self.assertRaises(ValueError):
                    faces.build(workers=bad_workers, paths=[], native_root=base / 'native', manifest_path=manifest_path)

    def test_static_sources_rejects_varfiles_traversal_unknown_family_and_corrupt_deflate(self):
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            var_dir = base / 'apps/docs/public/fonts/BloxwapSans/variable'
            var_dir.mkdir(parents=True)
            bad_entry = {
                'tag': 'v0.4.0',
                'asset': 'BloxwapSans.zip',
                'sha256': '0' * 64,
                'variableFiles': {'../../escape.woff2': '0' * 64},
                'files': [],
            }
            with patch.object(static_sources, 'REPO', base):
                with self.assertRaisesRegex(RuntimeError, 'Invalid BloxwapSans variable source path'):
                    static_sources._resolve_family('BloxwapSans', bad_entry, True, base / 'dist', base / 'cache')
            with self.assertRaisesRegex(RuntimeError, 'Unknown font families'):
                static_sources.resolve_sources(['NoSuchFamily'])

            buf = BytesIO()
            member = 'BloxwapSans/woff2/BloxwapSans-Regular.woff2'
            with ZipFile(buf, 'w', compression=8) as zf:
                zf.writestr(member, b'hello world' * 100)
                zf.writestr('BloxwapSans/OFL.txt', (static_sources.REPO / 'LICENSE').read_bytes())
                info = zf.getinfo(member)
                corrupt_offset = info.header_offset + 30 + len(info.filename) + 2
            raw = bytearray(buf.getvalue())
            raw[corrupt_offset] ^= 0xFF
            corrupt_zip = bytes(raw)
            entry = {
                'tag': 'v0.4.0',
                'asset': 'BloxwapSans.zip',
                'sha256': static_sources.sha256(corrupt_zip),
                'files': [{'path': member, 'sha256': '0' * 64}],
            }
            with patch.object(static_sources, 'urlopen', return_value=BytesIO(corrupt_zip)):
                with self.assertRaisesRegex(RuntimeError, 'Invalid release archive'):
                    static_sources.fetch_zip(entry, base / 'cache')

    def test_cache_hit_helpers_and_single_static_decode(self):
        var_path = faces.ROOT / 'fonts/BloxwapPixel/BloxwapPixel-Variable.woff2'
        web = faces.web_face((var_path, None))
        self.assertIsNone(faces._web_cache_hit((var_path, None)))
        self.assertIs(faces._web_cache_hit((var_path, web)), web)
        with TemporaryDirectory() as tmp:
            base = Path(tmp)
            static_path = base / 'BloxwapPixel-Regular.woff2'
            fb = FontBuilder(1000, isTTF=True)
            fb.setupGlyphOrder(['.notdef', 'A'])
            fb.setupCharacterMap({ord('A'): 'A'})
            empty = TTGlyphPen(None).glyph()
            fb.setupGlyf({'.notdef': empty, 'A': empty})
            fb.setupHorizontalMetrics({'.notdef': (500, 0), 'A': (600, 0)})
            fb.setupHorizontalHeader(ascent=800, descent=-200)
            fb.setupNameTable({'familyName': 'Bloxwap Pixel', 'styleName': 'Regular', 'version': 'Version 0.400'})
            fb.setupOS2(usWeightClass=400)
            fb.setupPost()
            fb.font.flavor = 'woff2'
            fb.save(static_path)
            static_sha = static_sources.sha256(static_path.read_bytes())
            sources = {
                ('BloxwapPixel', 'BloxwapPixel-Regular.woff2'): (
                    static_path, None, static_sha, 'BloxwapPixel.zip:BloxwapPixel/woff2/BloxwapPixel-Regular.woff2@v0.4.0',
                ),
            }
            native_root = base / 'native'
            task = (web, 400, 'Regular', None, native_root, sources)
            self.assertIsNone(faces._native_cache_hit(task))
            built = faces.native_face(task)
            self.assertEqual(built['registrationName'], 'BloxwapPixel-Regular')
            self.assertEqual(built['weight'], 400)
            hit_task = (web, 400, 'Regular', built, native_root, sources)
            self.assertIs(faces._native_cache_hit(hit_task), built)


if __name__ == '__main__':
    unittest.main()
