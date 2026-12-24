"""Regression tests for bwfont core geometry, script helpers, bench, and render edge cases (SIL OFL-1.1)."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from fontTools.ttLib import TTFont

from bwfont import build, geometry, preview, skeleton, spacing
from bwfont.arabic import core as ar_core
from bwfont.hangul import jamo as ko_jamo
from bwfont.kana import ctx as kana_ctx
from bwfont.pixel import geom as px_geom
import render

REPO = Path(__file__).resolve().parents[3]


class CoreGeometryEdgeTests(unittest.TestCase):
    def test_spacing_profile_ignores_empty_polygons(self):
        self.assertEqual(spacing.profile([np.empty((0, 2), dtype=np.float64)], [100.0]), [None])

    def test_skeleton_rejects_zero_direction_and_invalid_pen_or_slant(self):
        g = skeleton.G(skeleton.params_for("sans", 84), "test")
        with self.assertRaises(ValueError):
            g.pen(0, 0).to(100, 100, (0, 0), (1, 0))

        for stem, slant in ((-2.74 / 0.802, 0.0), (84.0, float("inf")), (84.0, 90.0)):
            bad_g = skeleton.G(skeleton.params_for("sans", stem, slant), "test")
            bad_g.stem(0, 0, 500)
            with self.assertRaises(ValueError):
                skeleton.outline(bad_g, geometry.Plan(), "test")

    def test_geometry_rejects_non_positive_splits_and_non_finite_cubics(self):
        seg = ((0.0, 0.0), (10.0, 20.0), (30.0, 40.0), (50.0, 0.0))
        for bad_n in (-1, 0, True):
            with self.assertRaises(ValueError):
                geometry.cubic_split_n(seg, bad_n)

        inf_seg = geometry.Seg("cubic", ((float("inf"), 0.0), (10.0, 20.0), (30.0, 40.0), (50.0, 0.0)))
        st = geometry.Stroke([inf_seg], [1.0, 1.0])
        pl = geometry.Plan()
        pl.begin("inf")
        with self.assertRaises(ValueError):
            geometry.stroke_outline(st, 22.0, pl)

    def test_compose_dotright_returns_none_when_anchor_or_ink_missing(self):
        params = skeleton.params_for("sans", 84)
        for anchors, ink in (({}, (0, 0, 50, 50)), ({"dotright": (450, 350)}, None)):
            outs = {
                "L": build.GlyphOut("L", [0x4C], advance=500, ink=(0, 0, 400, 700), anchors=anchors),
                "periodcentered": build.GlyphOut("periodcentered", [0xB7], advance=250, ink=ink),
            }
            self.assertIsNone(
                build._compose("Ldot", 0x13F, [("L", None), ("periodcentered", "dotright")], outs, params)
            )


class ScriptHelperEdgeTests(unittest.TestCase):
    def test_pixel_geom_guards_empty_poly_and_non_finite_coords(self):
        with self.assertRaises(ValueError):
            px_geom.poly([])
        with self.assertRaises(ValueError):
            px_geom.rrect(0, 0, float("nan"), 100, 10)
        with self.assertRaises(ValueError):
            px_geom._r(float("inf"))

    def test_arabic_apply_decor_rejects_empty_token(self):
        ctx = ar_core.Ctx(skeleton.G(skeleton.params_for("sans", 84), "a"), "isol")
        with self.assertRaisesRegex(ValueError, "unknown decor"):
            ar_core.apply_decor(ctx, [""])

    def test_kana_ctx_guards_zero_dir_degenerate_box_and_empty_stroke(self):
        with self.assertRaises(ValueError):
            kana_ctx._dir((0, 0))
        with self.assertRaises(ValueError):
            kana_ctx._dir(float("nan"))
        g = skeleton.G(skeleton.params_for("sans", 84), "k")
        with self.assertRaises(ValueError):
            kana_ctx.K(g, (0, 0, 84, 74), 1.0)
        with self.assertRaises(ValueError):
            kana_ctx.K(g, (0, 0, 500, 500), 1.0).S()

    def test_hangul_jamo_guards_zero_unit_and_zero_height_branch(self):
        with self.assertRaises(ValueError):
            ko_jamo._unit(0, 0)
        g = skeleton.G(skeleton.params_for("sans", 84), "h")
        ko_jamo.draw_cons(g, "s", (0, 0, 100, 0))
        self.assertGreater(len(g.strokes), 0)


class BenchAndRenderEdgeTests(unittest.TestCase):
    def test_bench_page_weight_blocks_traversal_and_summarize_ignores_malformed_rows(self):
        bench_dir = str(REPO / "bench")
        if bench_dir not in sys.path:
            sys.path.insert(0, bench_dir)
        import bench

        with tempfile.TemporaryDirectory() as tmp:
            bdir = Path(tmp)
            out = bdir / "apps/docs/out"
            out.mkdir(parents=True)
            (bdir / "apps/docs/secret.js").write_text("TOP_SECRET", encoding="utf-8")
            (out / "index.html").write_text('<script src="/../secret.js"></script>', encoding="utf-8")
            with patch.object(bench, "REPO", bdir, create=True):
                res = bench.page_weight()
            self.assertEqual(res["referenced_files"], {})
            self.assertEqual(res["missing_references"], ["/../secret.js"])

        self.assertEqual(
            bench.summarize([
                {"status": "ok", "wall_seconds": 1.0},
                {"stage": "x", "status": "ok", "wall_seconds": None},
                {"stage": "x", "status": "ok", "wall_seconds": float("nan")},
                {"stage": "x", "status": "ok", "wall_seconds": True},
            ]),
            [],
        )

    def test_preview_render_line_guards_invalid_metrics_and_negative_advance(self):
        with self.assertRaises(ValueError):
            preview.render_line([([], 500)], upm=0)
        with self.assertRaises(ValueError):
            preview.render_line([([], 500)], pad=-5)
        img = preview.render_line([([], -10000)])
        self.assertGreaterEqual(img.width, 1)
        self.assertGreaterEqual(img.height, 1)

    def test_render_lines_rejects_non_finite_variation_and_negative_pad(self):
        var_woff2 = REPO / "apps/docs/public/fonts/BloxwapSans/variable/BloxwapSans[wght].woff2"
        with tempfile.TemporaryDirectory() as tmp:
            vf_ttf = Path(tmp) / "vf.ttf"
            with TTFont(var_woff2) as font:
                font.flavor = None
                font.save(vf_ttf)
            for bad_w in (float("nan"), float("inf"), float("-inf")):
                with self.assertRaisesRegex(ValueError, "finite number"):
                    render.render_lines(str(vf_ttf), ["Hi"], wght=bad_w)
            with self.assertRaisesRegex(ValueError, "pad"):
                render.render_lines(str(vf_ttf), ["Hi"], pad=-1)
            with self.assertRaisesRegex(ValueError, "size"):
                render.render_lines(str(vf_ttf), ["Hi"], size=0)


if __name__ == "__main__":
    unittest.main()
