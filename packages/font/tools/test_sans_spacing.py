"""Spacing regressions for the Bloxwap Sans weight axis."""
import unittest

import numpy as np

from bwfont import build
from bwfont.geometry import Plan
from bwfont.kerning import make_family_kerning, make_kerning, _arr, _base_of, _profile

STEMS = (84, 22, 180)        # Regular first, as generate.py builds them


def _same_row_gap(params, outs, kern, state, first, second):
    """Closest horizontal approach of `first` followed by `second`, on the
    scanlines where both have ink, after class kerning (inf if they share no
    scanline, e.g. a quote before a period)."""
    a, b = _base_of(outs, first), _base_of(outs, second)
    k = 0
    if state is not None and a in state["c1"] and b in state["c2"]:
        k = kern.get(("public.kern1." + state["c1"][a], "public.kern2." + state["c2"][b]), 0)
    left, right = _profile(outs[first], params), _profile(outs[second], params)
    return min((left.adv + k + l - r for r, l in zip(left.right, right.left)
                if l is not None and r is not None), default=float("inf"))


def _build_family():
    """Upright and italic Sans masters at STEMS, kerned the way generate.py
    does it.  Returns {style: (masters, kerns, state)} with masters a list of
    (params, outs) in STEMS order."""
    upright_plan, italic_plan = Plan(), Plan()
    upright, italic = [], []
    for stem in STEMS:
        params, outs = build.make_master("sans", stem, 0, upright_plan, None)
        spacing = {name: (g.dx, g.advance) for name, g in outs.items()
                   if g.kind != "mark" and not g.components}
        build.add_composites(params, outs, "sans")
        upright.append((params, outs))
        params, outs = build.make_master("sans", stem, build.ITALIC_ANGLE, italic_plan, spacing)
        build.add_composites(params, outs, "sans")
        italic.append((params, outs))
    family = {}
    for style, masters in (("upright", upright), ("italic", italic)):
        kerned, state = make_family_kerning("sans", masters)
        family[style] = (masters, [k for k, _ in kerned], state)
    return family


class SansSpacingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build.load_glyph_modules()
        cls.family = _build_family()

    def gap(self, style, stem, pair):
        masters, kerns, state = self.family[style]
        i = STEMS.index(stem)
        params, outs = masters[i]
        return _same_row_gap(params, outs, kerns[i], state, *pair)

    def test_black_retains_space_between_round_letters(self):
        params, outs = build.make_master("sans", 180, 0, Plan(), None)
        o = _profile(outs["o"], params)
        gap = min(o.adv + left - right for left, right in zip(o.left, o.right)
                  if left is not None)
        self.assertGreaterEqual(gap, 54)

    def test_black_minimum_gaps(self):
        floors = {"oo": 54, "nn": 100, "HH": 120, "VZ": 50, "rt": 40, "ry": 40, "kv": 45}
        for pair, floor in floors.items():
            with self.subTest(pair=pair):
                self.assertGreaterEqual(self.gap("upright", 180, pair), floor)

    def test_black_kerned_pairs_stay_proportionate(self):
        nn = self.gap("upright", 180, "nn")
        self.assertGreaterEqual(self.gap("upright", 180, "Ty"), 0.75 * nn)
        for pair in ("AV", "To"):
            with self.subTest(pair=pair):
                self.assertGreaterEqual(self.gap("upright", 180, pair), nn)

    def test_black_tabular_figures(self):
        floors = {("one", "one"): 70, ("one", "zero"): 90, ("zero", "zero"): 70}
        for pair, floor in floors.items():
            with self.subTest(pair=pair):
                self.assertGreaterEqual(self.gap("upright", 180, pair), floor)

    def test_class_pairs_never_overlap(self):
        # Every pair of class representatives, kerned or not: a pair that only
        # collides at Thin or Black must still get its collision fix.
        for style, (masters, kerns, state) in self.family.items():
            reps1 = sorted(set(state["c1"].values()))
            reps2 = sorted(set(state["c2"].values()))
            for stem, (params, outs), kern in zip(STEMS, masters, kerns):
                prof = {b: _profile(outs[b], params) for b in set(reps1) | set(reps2)}
                lefts = np.stack([_arr(prof[b].left) for b in reps2])
                overlaps = []
                for a in reps1:
                    rights = prof[a].adv - _arr(prof[a].right)
                    rows = rights[None, :] + lefts
                    gaps = np.where(np.isnan(rows), np.inf, rows).min(axis=1)
                    for b, g in zip(reps2, gaps):
                        if g + kern.get(("public.kern1." + a, "public.kern2." + b), 0) < 0:
                            overlaps.append(a + "|" + b)
                with self.subTest(style=style, stem=stem):
                    self.assertEqual(overlaps, [])

    def test_masters_share_groups_and_pairs(self):
        for style, (masters, kerns, state) in self.family.items():
            keys = [set(k) for k in kerns]
            with self.subTest(style=style):
                self.assertTrue(all(k == keys[0] for k in keys))

    def test_thin_and_regular_spacing_unchanged(self):
        expected = {
            22: {"n": 530, "o": 526, "H": 644, "A": 583, "V": 574, "one": 529, "zero": 529},
            84: {"n": 548, "o": 541, "H": 673, "A": 619, "V": 608, "one": 560, "zero": 560},
        }
        for style, (masters, _, _) in self.family.items():
            for stem, advances in expected.items():
                outs = masters[STEMS.index(stem)][1]
                with self.subTest(style=style, stem=stem):
                    self.assertEqual({g: outs[g].advance for g in advances}, advances)

    def test_italic_diagonals_clear_the_top_bar_of_z(self):
        upright_plan, italic_plan = Plan(), Plan()
        state = None
        for stem in STEMS:
            with self.subTest(stem=stem):
                _, upright = build.make_master("sans", stem, 0, upright_plan, None)
                spacing = {name: (g.dx, g.advance) for name, g in upright.items()
                           if g.kind != "mark" and not g.components}
                params, glyphs = build.make_master("sans", stem, build.ITALIC_ANGLE, italic_plan, spacing)
                build.add_composites(params, glyphs, "sans")
                kern, _, state = make_kerning("sans", params, glyphs, state)
                z = _profile(glyphs["Z"], params)
                for name in ("V", "W"):
                    first = "public.kern1." + state["c1"][name]
                    second = "public.kern2." + state["c2"]["Z"]
                    preceding = _profile(glyphs[name], params)
                    gap = min(preceding.adv + kern.get((first, second), 0) + left - right
                              for left, right in zip(z.left, preceding.right)
                              if left is not None and right is not None)
                    self.assertGreater(gap, 0, name + "Z")

    def test_italic_black_keeps_room(self):
        for pair, floor in {"nn": 100, "oo": 50, "VZ": 50}.items():
            with self.subTest(pair=pair):
                self.assertGreaterEqual(self.gap("italic", 180, pair), floor)


if __name__ == "__main__":
    unittest.main()
