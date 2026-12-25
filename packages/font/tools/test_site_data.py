"""Hyperglot cache invalidation and recovery tests (SIL OFL-1.1)."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import site_data


class LanguageCacheTests(unittest.TestCase):
    def test_hyperglot_pickle_does_not_collide_with_result_cache(self):
        from hyperglot import language

        previous = language.LANGUAGE_CACHE_FILE
        paths = []

        def check(path, checker):
            native = Path(language.LANGUAGE_CACHE_FILE)
            # Simulate Hyperglot's write while our result cache is a directory.
            self.assertTrue(native.is_absolute())
            self.assertNotEqual(native, cache)
            native.write_bytes(b"internal pickle")
            paths.append(native)
            return {"count": 0, "scripts": []}

        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp) / ".hyperglot-cache"
            cache.mkdir()
            with (patch.object(site_data, "CACHE", cache),
                  patch.object(site_data, "_check_languages", side_effect=check)):
                site_data._languages_of(Path(tmp) / "font.ttf")
                self.assertTrue(cache.is_dir())
                # Persistent pickle files must never be published into CACHE.
                self.assertEqual(list(cache.glob("*.pickle")), [])
        self.assertEqual(language.LANGUAGE_CACHE_FILE, previous)
        self.assertFalse(paths[0].exists())

    def test_hyperglot_never_loads_untrusted_pickle_from_cache(self):
        from hyperglot import language

        seen_exists = []

        def check(path, checker):
            native = Path(language.LANGUAGE_CACHE_FILE)
            seen_exists.append(native.exists())
            return {"count": 0, "scripts": []}

        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp) / ".hyperglot-cache"
            cache.mkdir()
            (cache / f"languages-{site_data.version('hyperglot')}.pickle").write_bytes(b"untrusted pickle")
            with (patch.object(site_data, "CACHE", cache),
                  patch.object(site_data, "_check_languages", side_effect=check)):
                site_data._languages_of(Path(tmp) / "font.ttf")
        self.assertEqual(seen_exists, [False])

    def test_legacy_pickle_is_replaced_with_cache_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp) / ".hyperglot-cache"
            cache.write_bytes(b"old Hyperglot pickle")
            with patch.object(site_data, "CACHE", cache):
                site_data.prepare_language_cache()
                self.assertTrue(cache.is_dir())

    def test_content_version_and_corrupt_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            font = Path(tmp) / "font.ttf"
            font.write_bytes(b"first font")
            result = {"count": 1, "scripts": [{"script": "Latin", "languages": []}]}
            with (patch.object(site_data, "CACHE", Path(tmp) / "cache"),
                  patch.object(site_data, "version", return_value="1.0") as version,
                  patch.object(site_data, "_languages_of", return_value=result) as compute):
                self.assertEqual(site_data.languages_of(font), result)
                self.assertEqual(site_data.languages_of(font), result)
                self.assertEqual(compute.call_count, 1)
                font.write_bytes(b"changed font")
                self.assertEqual(site_data.languages_of(font), result)
                self.assertEqual(compute.call_count, 2)
                version.return_value = "2.0"
                self.assertEqual(site_data.languages_of(font), result)
                self.assertEqual(compute.call_count, 3)
                for cached in site_data.CACHE.glob("*.json"):
                    cached.write_text("{broken")
                self.assertEqual(site_data.languages_of(font), result)
                self.assertEqual(compute.call_count, 4)

    def test_errors_are_not_cached(self):
        with tempfile.TemporaryDirectory() as tmp:
            font = Path(tmp) / "font.ttf"
            font.write_bytes(b"font")
            with (patch.object(site_data, "CACHE", Path(tmp) / "cache"),
                  patch.object(site_data, "version", return_value="1.0"),
                  patch.object(site_data, "_languages_of", return_value={"error": "unavailable"}) as compute):
                site_data.languages_of(font)
                site_data.languages_of(font)
                self.assertEqual(compute.call_count, 2)
                self.assertFalse(site_data.CACHE.exists())


class CodepointBoundsTests(unittest.TestCase):
    def test_rejects_negative_and_out_of_range_codepoints(self):
        for bad in (-1, 0xD800, 0xDFFF, 0x110000, 2 ** 31):
            with self.assertRaises(ValueError):
                site_data.coverage_of({bad: "a"})
            with self.assertRaises(ValueError):
                site_data.category_of(bad)
        for start, end in ((-1, 5), (0, 0x110000), (0, 2 ** 31)):
            with self.assertRaises(ValueError):
                site_data._assigned(start, end)
        self.assertEqual(site_data._assigned(0x42, 0x41), 0)
        self.assertEqual(site_data.category_of(0x41), "Uppercase")
        cov = site_data.coverage_of({0x41: "A"})
        self.assertEqual(cov["blocks"][0]["name"], "Basic Latin")

    def test_compact_glyphs_and_languages_roundtrip(self):
        glyphs = [
            {"n": "a", "u": 0x61, "d": "Latin small letter a", "c": "Lowercase", "s": "Latin", "a": 560},
            {"n": "uniAC00", "u": 0xAC00, "d": "Hangul syllable ga", "c": "Hangul syllables", "s": "Hangul", "a": 920},
            {"n": "uni4E00", "u": 0x4E00, "d": "Cjk unified ideograph-4e00", "c": "Ideographs", "s": "Han", "a": 1000},
            {"n": "a.ss01", "u": None, "d": "Latin small letter a", "c": "Alternates", "s": "Latin", "a": 560, "t": "a", "f": "ss01"},
            {"n": ".notdef", "u": None, "c": "Unencoded", "s": "Common", "a": 600},
        ]
        packed = site_data.encode_glyphs_payload("sans", glyphs, "v1")
        self.assertEqual(packed["rows"][1][0], "")
        self.assertEqual(len(packed["rows"][1]), 5)
        self.assertEqual(site_data.decode_glyphs_payload(packed), glyphs)

        langs = {
            "count": 1,
            "scripts": [
                {"script": "Latin", "count": 1, "languages": [{"iso": "eng", "name": "English", "family": "sans", "families": ["sans", "mono"]}]},
            ],
        }
        enc = site_data.encode_languages_payload(langs, "v1")
        self.assertEqual(enc["families"], ["sans", "mono"])
        self.assertEqual(enc["scripts"][0]["languages"][0]["family"], 0)
        self.assertEqual(enc["scripts"][0]["languages"][0]["families"], [0, 1])

        for bad_payload in (
            {"rows": [], "categories": [], "scripts": [], "glyphs": []},
            {"rows": [["a", 0x61, 9, 0, 500]], "categories": ["L"], "scripts": ["Lat"]},
            {"rows": [["a", 0x61, -1, 0, 500]], "categories": ["L"], "scripts": ["Lat"]},
            {"rows": [["a", 0xD800, 0, 0, 500]], "categories": ["L"], "scripts": ["Lat"]},
            {"rows": [["a", 0x61]], "categories": ["L"], "scripts": ["Lat"]},
        ):
            with self.assertRaises(ValueError):
                site_data.decode_glyphs_payload(bad_payload)


if __name__ == "__main__":
    unittest.main()
