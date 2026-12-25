"""Regression tests for Han SVG path and IDS composition engine edge cases (SIL OFL-1.1)."""
import unittest

from bwfont.han import engine


class HanEngineTests(unittest.TestCase):
    def test_parse_path_rejects_malformed_inputs(self):
        for bad in ("L10 10", "Q10 20 30 40", "C10 20 30 40 50 60", "M10", "M10 L20 30", "m10 10",
                    "M 0 0 Z", "M 0 0 H 50", "M 0 0 V 50", "M 0 0 A 10 10 0 0 1 20 20", "M 1e2 20"):
            with self.assertRaises(ValueError, msg=f"expected ValueError for {bad!r}"):
                engine.parse_path(bad)
        segs = engine.parse_path("M100 200 L300 400")
        self.assertEqual(segs, [("line", (100.0, 800.0), (300.0, 600.0))])

    def test_split_corners_and_prepared_handle_empty_strokes(self):
        self.assertEqual(engine.split_corners([]), [])
        comp = engine.Comp("__empty_stroke__", ["M0 0"])
        self.assertEqual(engine.prepared(comp), [[]])

    def test_parse_ids_rejects_empty_truncated_deep_and_trailing_inputs(self):
        for bad in ("", "⿲木木", "⿰" * 2000 + "木" * 2001, "{unclosed", "{}", "木木"):
            with self.assertRaises(ValueError, msg=f"expected ValueError for {bad!r}"):
                engine.parse_ids(bad)
        self.assertEqual(engine.parse_ids("⿰木木"), ("⿰", ["木", "木"]))
        self.assertEqual(engine.parse_ids("⿰{foo}木"), ("⿰", ["{foo}", "木"]))

    def test_share_and_density_scale_guard_degenerate_values(self):
        engine.COMPONENTS["__test_han_edge__"] = engine.Comp(
            "__test_han_edge__",
            ["M0 100 L900 100", "M0 300 L900 300"],
            share={"L": 1.0, "R": 0.0, "T": float("nan")},
        )
        try:
            for pos in ("L", "R", "T"):
                with self.assertRaises(ValueError):
                    engine._share("__test_han_edge__", pos, "x")
            self.assertEqual(engine.density_scale([("__test_han_edge__", (0, 0, 1000, 1000))], 0.0, 0.0), 1.0)
        finally:
            engine.COMPONENTS.pop("__test_han_edge__", None)


if __name__ == "__main__":
    unittest.main()
