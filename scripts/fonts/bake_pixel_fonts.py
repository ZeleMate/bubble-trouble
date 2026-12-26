# /// script
# requires-python = ">=3.12"
# dependencies = ["brotli==1.2.1", "fonttools==4.69.1", "pillow==13.0.0"]
#
# [tool.uv]
# # Same 7-day supply-chain cooldown as the app's dependencies.
# exclude-newer = "7 days"
# ///
"""Bake the letters of the Retro shell: Cinzel, cut into hard pixels at a few fixed sizes.

A size of 16 gives a font whose letters fall on the pixel grid at any multiple of 16 px, as
the bitmap fonts of 1996 did. Each size is drawn by itself, so that strokes stay even.
It also takes the figures for the Modern shell from the same font, as they are.

    uv run scripts/fonts/bake_pixel_fonts.py
"""

import hashlib
import io
import urllib.request
from pathlib import Path

from fontTools import subset
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont

SOURCE = (
    "https://raw.githubusercontent.com/google/fonts/"
    "c64935d1d8d5d77cdc359e99f57ee2252e6ce07d/ofl/cinzel/Cinzel%5Bwght%5D.ttf"
)
SOURCE_SHA256 = "f4d83d34d1f6c741193e4acf4b3dff9531e5a67b6aa65228d00a7db72a4e0f34"
OUT_DIR = Path(__file__).resolve().parents[2] / "public" / "fonts"

# For each size the weight, and how much ink a pixel needs to count, out of 255. The hairlines
# of small letters need the lower threshold.
CUTS = {12: (560, 80), 16: (600, 104), 22: (600, 104), 32: (620, 104)}
CHARS = "".join(chr(code) for code in range(0x20, 0x7F)) + "·°–—…‘’“”"
UNITS_PER_PIXEL = 64

# Not in Cinzel. The star of the Medals, and of the title menu.
STAR = """
.....#.....
.....#.....
....###....
....###....
###########
.#########.
..#######..
...#####...
..#######..
..###.###..
.##.....##.
"""

Pixels = set[tuple[int, int]]
"""The inked pixels of a letter, from the baseline up."""


def load_source() -> bytes:
    with urllib.request.urlopen(SOURCE, timeout=60) as response:  # noqa: S310
        data: bytes = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != SOURCE_SHA256:
        raise SystemExit(f"Unexpected font: {digest}")
    return data


def rasterise(
    font: ImageFont.FreeTypeFont, char: str, threshold: int
) -> tuple[Pixels, int]:
    """Return the pixels of a letter and how far the next one stands from it."""
    size = int(font.size)
    pad, baseline = size, size * 2
    image = Image.new("L", (size * 4, size * 3))
    ImageDraw.Draw(image).text((pad, baseline), char, fill=255, font=font, anchor="ls")
    ink = image.load()
    pixels = {
        (x - pad, baseline - 1 - y)
        for y in range(image.height)
        for x in range(image.width)
        if ink[x, y] > threshold
    }
    return pixels, max(1, round(font.getlength(char)))


def star_pixels(size: int) -> tuple[Pixels, int]:
    rows = STAR.split()
    # At the height of the capitals.
    bottom = round((size * 0.7 - len(rows)) / 2)
    pixels = {
        (x, bottom + len(rows) - 1 - y)
        for y, row in enumerate(rows)
        for x, mark in enumerate(row)
        if mark == "#"
    }
    return pixels, len(rows[0]) + 1


def times_pixels(size: int) -> tuple[Pixels, int]:
    """Two crossed strokes. The hairlines of the original get lost at these sizes."""
    span = round(size * 0.36) | 1
    thick = 1 if size < 16 else 2
    bottom = max(1, round((size * 0.7 - span) / 2))
    pixels = {
        (x + t, bottom + i)
        for i in range(span)
        for x in (i, span - 1 - i)
        for t in range(thick)
    }
    return pixels, span + thick + 1


def outline(pixels: Pixels):
    """One rectangle for each run of pixels in a row."""
    pen = TTGlyphPen(None)
    u = UNITS_PER_PIXEL
    for x, y in sorted(pixels, key=lambda p: (p[1], p[0])):
        if (x - 1, y) in pixels:
            continue
        end = x + 1
        while (end, y) in pixels:
            end += 1
        pen.moveTo((x * u, y * u))
        pen.lineTo((x * u, (y + 1) * u))
        pen.lineTo((end * u, (y + 1) * u))
        pen.lineTo((end * u, y * u))
        pen.closePath()
    return pen.glyph()


def bake(source: bytes, size: int, weight: int, threshold: int) -> bytes:
    font = ImageFont.truetype(io.BytesIO(source), size, layout_engine=ImageFont.Layout.BASIC)
    font.set_variation_by_axes([weight])
    letters = {char: rasterise(font, char, threshold) for char in CHARS}
    letters["★"] = star_pixels(size)
    letters["×"] = times_pixels(size)

    names = {char: f"u{ord(char):04X}" for char in letters}
    u = UNITS_PER_PIXEL
    glyphs = {".notdef": outline(set())}
    metrics = {".notdef": (size * u // 2, 0)}
    for char, (pixels, advance) in letters.items():
        glyphs[names[char]] = outline(pixels)
        metrics[names[char]] = (advance * u, min((x for x, _ in pixels), default=0) * u)

    family = f"Tide Pixel {size}"
    builder = FontBuilder(size * u, isTTF=True)
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap({ord(char): name for char, name in names.items()})
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics(metrics)
    builder.setupHorizontalHeader(ascent=size * u, descent=-size * u // 4)
    builder.setupNameTable(
        {
            "copyright": "Copyright 2020 The Cinzel Project Authors",
            "familyName": family,
            "styleName": "Regular",
            "fullName": family,
            "psName": family.replace(" ", ""),
            "version": "1.0",
            "licenseDescription": "SIL Open Font License, Version 1.1",
            "licenseInfoURL": "https://openfontlicense.org",
        }
    )
    builder.setupOS2(sTypoAscender=size * u, sTypoDescender=-size * u // 4, usWinAscent=size * u, usWinDescent=size * u // 4)
    builder.setupPost()
    # A fixed date, so that the same letters give the same file.
    builder.font["head"].created = builder.font["head"].modified = 3_849_984_000
    builder.font.recalcTimestamp = False
    builder.font.flavor = "woff2"
    out = io.BytesIO()
    builder.save(out)
    return out.getvalue()


def subset_numerals(source: bytes) -> bytes:
    """The figures of Modern. In Marcellus a 0 looks like an O."""
    font = instantiateVariableFont(TTFont(io.BytesIO(source)), {"wght": 440})
    options = subset.Options(flavor="woff2", layout_features=["kern"])
    subsetter = subset.Subsetter(options)
    subsetter.populate(text="0123456789")
    subsetter.subset(font)
    font.recalcTimestamp = False
    out = io.BytesIO()
    subset.save_font(font, out, options)
    return out.getvalue()


def main() -> None:
    source = load_source()
    numerals = OUT_DIR / "cinzel-numerals-440-normal.woff2"
    numerals.write_bytes(subset_numerals(source))
    print(f"{numerals.name}: {numerals.stat().st_size} bytes")
    for size, (weight, threshold) in CUTS.items():
        path = OUT_DIR / f"tide-pixel-{size}.woff2"
        path.write_bytes(bake(source, size, weight, threshold))
        print(f"{path.name}: {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
