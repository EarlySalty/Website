#!/usr/bin/env python3
import re
import unittest
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


class Phase4ContractTest(unittest.TestCase):
    def test_logos_are_round_with_transparent_corners(self) -> None:
        for name, size in (("favicon-64.png", 64), ("logo-192.png", 192)):
            with self.subTest(name=name):
                im = Image.open(ROOT / "dl-brand/logo" / name)
                self.assertEqual(im.size, (size, size))
                self.assertEqual(im.mode, "RGBA")
                for p in [(0, 0), (size - 1, 0), (0, size - 1), (size - 1, size - 1)]:
                    self.assertEqual(im.getpixel(p)[3], 0, f"Ecke {p} nicht transparent")
                self.assertGreater(im.getpixel((size // 2, size // 2))[3], 0)

    def test_wordmark_rendered_larger(self) -> None:
        checks = [
            ("dl-landing/src/site.css", ".brand-wordmark-img", "height: 54px"),
            ("deco-elevator-new/styles.css", ".brand-wordmark-img", "height: 54px"),
            ("dl-patch/src/patch.css", ".patch-brand .brand-wordmark-img", "height: 54px"),
            ("dl-brand/world.css", ".deadlock-world .world-header .brand-wordmark-img", "height: 48px"),
            ("dl-coaching/src/index.css", ".header-row .brand-wordmark-img", "height: 44px"),
        ]
        for path, selector, declaration in checks:
            with self.subTest(path=path):
                css = (ROOT / path).read_text()
                rule = re.search(rf"^{re.escape(selector)}\s*\{{([^}}]*)\}}", css, re.MULTILINE)
                self.assertIsNotNone(rule, f"{selector} fehlt")
                self.assertIn(declaration, rule.group(1))

    def test_world_pages_use_the_shared_wordmark_rule(self) -> None:
        for path in ("dl-activity/index.html", "dl-tierlist/index.html"):
            with self.subTest(path=path):
                page = (ROOT / path).read_text()
                self.assertIn('href="/brand/world.css"', page)
                self.assertRegex(page, r"<body[^>]*\bdeadlock-world\b")
                header = page.split('class="world-header"', 1)[1].split("</header>", 1)[0]
                self.assertIn('class="brand-wordmark-img"', header)

    def test_no_box_shadow_on_round_logo(self) -> None:
        css = (ROOT / "dl-landing/src/site.css").read_text()
        brand_logo = css.split(".brand-logo {", 1)[1].split("}", 1)[0]
        self.assertNotIn("box-shadow", brand_logo)

    def test_hotel_hall_dark_fully_removed(self) -> None:
        self.assertFalse((ROOT / "deco-elevator-new/assets/deco/hotel-hall-dark.png").exists())
        for f in [ROOT / "dl-landing/mitspieler/index.html", ROOT / "deco-elevator-new/styles.css"]:
            self.assertNotIn("hotel-hall-dark", f.read_text())
        self.assertTrue((ROOT / "dl-landing/public/images/hero-mitspieler-deco.png").exists())


if __name__ == "__main__":
    unittest.main()
