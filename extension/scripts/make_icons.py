"""Draw the toolbar icons (a blue shield with a check mark) as PNGs. Standard library only.

    python extension/scripts/make_icons.py
"""
from __future__ import annotations

import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "src" / "icons"
BLUE = (31, 79, 209)
WHITE = (255, 255, 255)
SS = 4  # supersampling per axis


def _bezier(p0, p1, p2, n=24):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1])
            for t in (i / n for i in range(1, n + 1))]


# Shield outline in 0..1 coordinates.
SHIELD = [(0.5, 0.05), (0.88, 0.17), (0.88, 0.47)]
SHIELD += _bezier((0.88, 0.47), (0.86, 0.80), (0.5, 0.96))
SHIELD += _bezier((0.5, 0.96), (0.14, 0.80), (0.12, 0.47))
SHIELD += [(0.12, 0.17)]
CHECK = [(0.31, 0.50), (0.45, 0.64), (0.70, 0.36)]


def _inside(x, y, poly):
    hit = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def _near_line(x, y, pts, width):
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        dx, dy = x2 - x1, y2 - y1
        t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
        if (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2 <= (width / 2) ** 2:
            return True
    return False


def render(size: int) -> bytes:
    rows = []
    stroke = 0.11 if size <= 16 else 0.095
    for py in range(size):
        row = bytearray([0])  # PNG filter: none
        for px in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    x, y = (px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size
                    if not _inside(x, y, SHIELD):
                        continue
                    c = WHITE if _near_line(x, y, CHECK, stroke) else BLUE
                    r, g, b, a = r + c[0], g + c[1], b + c[2], a + 1
            n = SS * SS
            row += bytes([r // a, g // a, b // a, 255 * a // n] if a else [0, 0, 0, 0])
        rows.append(bytes(row))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (16, 32, 48, 96, 128):
        (OUT / f"icon-{size}.png").write_bytes(render(size))
        print("wrote", OUT / f"icon-{size}.png")
