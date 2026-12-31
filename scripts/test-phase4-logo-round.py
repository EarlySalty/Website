#!/usr/bin/env python3
import re
import struct
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def paeth(left: int, up: int, corner: int) -> int:
    guess = left + up - corner
    return min((left, up, corner), key=lambda value: abs(guess - value))


def png_alpha(path: Path) -> tuple[int, int, list[bytes]]:
    data = path.read_bytes()
    width, height, depth, color, _, _, interlace = struct.unpack(">IIBBBBB", data[16:29])
    if (depth, color, interlace) != (8, 6, 0):
        raise AssertionError(f"{path} ist kein 8-Bit-RGBA-PNG")
    packed, offset = b"", 8
    while offset < len(data):
        length, kind = struct.unpack(">I4s", data[offset:offset + 8])
        if kind == b"IDAT":
            packed += data[offset + 8:offset + 8 + length]
        offset += length + 12
    raw, stride = zlib.decompress(packed), width * 4
    previous, rows = bytearray(stride), []
    for y in range(height):
        start = y * (stride + 1)
        method, line = raw[start], bytearray(raw[start + 1:start + 1 + stride])
        for i in range(stride):
            left = line[i - 4] if i >= 4 else 0
            corner = previous[i - 4] if i >= 4 else 0
            up = previous[i]
            line[i] = (line[i] + (0, left, up, (left + up) // 2, paeth(left, up, corner))[method]) & 255
        rows.append(bytes(line[3::4]))
        previous = line
    return width, height, rows


class Phase4ContractTest(unittest.TestCase):
    def test_logos_are_round_with_transparent_corners(self) -> None:
        for name, size in (("favicon-64.png", 64), ("logo-192.png", 192)):
            with self.subTest(name=name):
                width, height, alpha = png_alpha(ROOT / "dl-brand/logo" / name)
                self.assertEqual((width, height), (size, size))
                for p in [(0, 0), (size - 1, 0), (0, size - 1), (size - 1, size - 1)]:
                    self.assertEqual(alpha[p[1]][p[0]], 0, f"Ecke {p} nicht transparent")
                self.assertGreater(alpha[size // 2][size // 2], 0)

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
