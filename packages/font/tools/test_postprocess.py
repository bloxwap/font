import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch
import postprocess

class AtomicDistributionTests(unittest.TestCase):
    def test_missing_inputs_preserve_previous_distribution(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            old = root / 'fonts/BloxwapSans/variable/good.ttf'
            old.parent.mkdir(parents=True)
            old.write_bytes(b'previous')
            with patch.object(postprocess, 'ROOT', root):
                with self.assertRaises(RuntimeError):
                    postprocess.run(['sans'])
            self.assertEqual(old.read_bytes(), b'previous')

    def test_autohint_skips_cjk_and_pixel_and_disables_composite_hinting(self):
        calls = []
        fake_mod = types.SimpleNamespace(ttfautohint=lambda **kwargs: calls.append(kwargs))
        with patch.dict(sys.modules, {'ttfautohint': fake_mod}):
            for ps in ('BloxwapSansKR', 'BloxwapMonoKR', 'BloxwapSansSC', 'BloxwapMonoSC',
                       'BloxwapSansJP', 'BloxwapMonoJP', 'BloxwapPixel'):
                self.assertFalse(postprocess.autohint(Path(f'{ps}-Regular.ttf'), Path('out.ttf')))
            self.assertEqual(calls, [])
            self.assertTrue(postprocess.autohint(Path('BloxwapSans-Regular.ttf'), Path('out.ttf')))
            self.assertEqual(len(calls), 1)
            self.assertIs(calls[0]['hint_composites'], False)

    def test_set_overlap_flags_handles_empty_composite_and_simple_glyphs(self):
        from fontTools.fontBuilder import FontBuilder
        from fontTools.pens.ttGlyphPen import TTGlyphPen
        from fontTools.ttLib.tables._g_l_y_f import Glyph

        fb = FontBuilder(1000, isTTF=True)
        fb.setupGlyphOrder(['.notdef', 'empty_comp', 'empty_simple'])
        fb.setupCharacterMap({})
        pen = TTGlyphPen(None)
        fb.setupGlyf({'.notdef': pen.glyph(), 'empty_comp': pen.glyph(), 'empty_simple': pen.glyph()})
        fb.setupHorizontalMetrics({'.notdef': (500, 0), 'empty_comp': (500, 0), 'empty_simple': (500, 0)})
        fb.setupHorizontalHeader(ascent=800, descent=-200)
        fb.setupNameTable({'familyName': 'T', 'styleName': 'R'})
        fb.setupOS2()
        fb.setupPost()
        comp = Glyph()
        comp.numberOfContours = -1
        comp.components = []
        simp = Glyph()
        simp.numberOfContours = 1
        simp.flags = []
        fb.font['glyf']['empty_comp'] = comp
        fb.font['glyf']['empty_simple'] = simp
        postprocess.set_overlap_flags(fb.font)

if __name__ == '__main__':
    unittest.main()
