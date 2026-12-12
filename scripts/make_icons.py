"""Draws the app icons: the turntable seen from above, with its degree marks.

    python3 scripts/make_icons.py

Needs Pillow. Writes PNG icons and an SVG favicon into public/icons.
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
INK = (23, 25, 27)
BONE = (235, 230, 222)
SIGNAL = (210, 64, 28)


def draw(size: int, inset: float) -> Image.Image:
    """inset is the share of the canvas kept clear around the mark (maskable icons need more)."""
    scale = 4
    s = size * scale
    image = Image.new("RGB", (s, s), INK)
    pen = ImageDraw.Draw(image)
    centre = s / 2
    outer = s / 2 * (1 - inset)

    for mark in range(0, 360, 15):
        angle = math.radians(mark)
        major = mark % 90 == 0
        length = outer * (0.26 if major else 0.15)
        width = max(1, round(s * (0.021 if major else 0.013)))
        colour = SIGNAL if mark == 0 else BONE
        x0 = centre + math.sin(angle) * outer
        y0 = centre - math.cos(angle) * outer
        x1 = centre + math.sin(angle) * (outer - length)
        y1 = centre - math.cos(angle) * (outer - length)
        pen.line([(x0, y0), (x1, y1)], fill=colour, width=width)

    # The figure on the turntable, seen from above.
    r = outer * 0.2
    pen.ellipse([centre - r, centre - r, centre + r, centre + r], fill=BONE)
    return image.resize((size, size), Image.LANCZOS)


def favicon() -> str:
    marks = []
    for mark in range(0, 360, 30):
        angle = math.radians(mark)
        major = mark % 90 == 0
        inner = 19 if major else 22.5
        colour = "#d2401c" if mark == 0 else "#ebe6de"
        marks.append(
            f'<path d="M{32 + math.sin(angle) * 27:.1f} {32 - math.cos(angle) * 27:.1f}'
            f'L{32 + math.sin(angle) * inner:.1f} {32 - math.cos(angle) * inner:.1f}" stroke="{colour}" '
            f'stroke-width="{2.6 if major else 1.8}"/>'
        )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        '<rect width="64" height="64" rx="12" fill="#17191b"/>'
        + "".join(marks)
        + '<circle cx="32" cy="32" r="5.6" fill="#ebe6de"/>'
        "</svg>\n"
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    draw(192, 0.2).save(OUT / "icon-192.png", optimize=True)
    draw(512, 0.2).save(OUT / "icon-512.png", optimize=True)
    draw(512, 0.34).save(OUT / "icon-maskable-512.png", optimize=True)
    draw(180, 0.22).save(OUT / "apple-touch-icon.png", optimize=True)
    (OUT / "favicon.svg").write_text(favicon(), encoding="utf-8")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
