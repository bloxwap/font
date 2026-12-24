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

if __name__ == '__main__':
    unittest.main()
