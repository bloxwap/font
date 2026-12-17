"""Mono composites stay on the 600-unit cell (SIL OFL-1.1)."""
from concurrent.futures import ProcessPoolExecutor
import unittest

from bwfont import build as B
from bwfont.families import FAMILIES
from bwfont.geometry import Plan


def _build_mono_master(stem_label):
    stem, label = stem_label
    B.load_glyph_modules({"core"})
    params, outs = B.make_master(FAMILIES["mono"], stem, 0, Plan(), None)
    B.add_composites(params, outs, "mono")
    return label, outs


class MonoCellTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        masters = ((22, "Thin"), (84, "Regular"), (180, "Black"))
        with ProcessPoolExecutor(max_workers=len(masters)) as pool:
            cls.outs = dict(pool.map(_build_mono_master, masters))

    def test_encoded_advances_are_cell_multiples(self):
        bad = []
        for label, outs in self.outs.items():
            for glyph in outs.values():
                if not glyph.unicodes:
                    continue
                if glyph.advance % 600 != 0:
                    bad.append(f"{label} {glyph.name} {glyph.advance}")
        self.assertEqual(bad, [])

    def test_known_overflows_are_one_cell(self):
        regular = self.outs["Regular"]
        by_cp = {cp: glyph for glyph in regular.values() for cp in glyph.unicodes}
        for cp, name in ((0x10F, "dcaron"), (0x13E, "lcaron"), (0x140, "ldot"),
                         (0x149, "napostrophe"), (0x165, "tcaron"), (0x386, "Alphatonos"),
                         (0x1F08, "Greek capital with breathing")):
            glyph = by_cp.get(cp)
            self.assertIsNotNone(glyph, name)
            self.assertEqual(glyph.advance, 600, name)
