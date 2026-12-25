"""Combined stylesheet italic rule matching for companion scripts."""
from __future__ import annotations

import unittest

from bwfont.families import FAMILIES
from check_scripts import PUBLIC, REQUIRED, combined_italic_rules
from webfonts import _face


class CheckScriptsCssTests(unittest.TestCase):
    def test_matches_minified_and_formatted_rules(self):
        minified = "\n".join([
            _face("Bloxwap Sans", "fonts/BloxwapSansArabic/variable/BloxwapSansArabic%5Bwght%5D.woff2", "normal", (100, 900), "U+60C-6FF"),
            _face("Bloxwap Sans", "fonts/BloxwapSansArabic/variable/BloxwapSansArabic%5Bwght%5D.woff2", "italic", (100, 900), "U+60C-6FF"),
            _face("Bloxwap Sans Arabic", "fonts/BloxwapSansArabic/variable/BloxwapSansArabic%5Bwght%5D.woff2", "italic", (100, 900), None),
        ])
        formatted = """
@font-face {
  font-family: "Bloxwap Sans";
  src: url("fonts/BloxwapSansArmenian/variable/BloxwapSansArmenian-Italic%5Bwght%5D.woff2") format("woff2");
  font-weight: 100 900;
  font-style: italic;
  font-display: swap;
}
@font-face {
  font-family: "Bloxwap Sans Armenian";
  src: url("fonts/BloxwapSansArmenian/variable/BloxwapSansArmenian-Italic%5Bwght%5D.woff2") format("woff2");
  font-style: italic;
}
"""
        self.assertEqual(len(combined_italic_rules(minified, "sans", "BloxwapSansArabic")), 1)
        self.assertEqual(combined_italic_rules(minified, "mono", "BloxwapSansArabic"), [])
        arm = combined_italic_rules(formatted, "sans", "BloxwapSansArmenian")
        self.assertEqual(len(arm), 1)
        self.assertIn("-Italic", arm[0])
        commented = "/* " + minified + " */"
        self.assertEqual(combined_italic_rules(commented, "sans", "BloxwapSansArabic"), [])

    def test_committed_stylesheet_has_combined_italic_rule_for_every_companion(self):
        css = (PUBLIC / "bloxwap-font.css").read_text(encoding="utf-8")
        for script in REQUIRED:
            for style in ("sans", "mono"):
                fid = f"{style}-{script}"
                fam = FAMILIES[fid]
                rules = combined_italic_rules(css, style, fam.ps)
                self.assertEqual(len(rules), 1, f"{fid}: missing combined italic rule")
                self.assertEqual("-Italic" in rules[0], fam.italic, f"{fid}: wrong combined italic face")


if __name__ == "__main__":
    unittest.main()
