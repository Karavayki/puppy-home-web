#!/usr/bin/env python3
"""Put screenshots of the original pygame game and of this port next to each other.

    python3 tools/side_by_side.py ORIGINAL_DIR PORT_DIR OUT_DIR

ORIGINAL_DIR: output of `python3 tools/drive.py shots DIR` in the original repo.
PORT_DIR: the e2e-shots/ folder that `npm run e2e` (or CI) writes.
Files are matched by their number prefix (00_title, 11_level1_..., 20_results, ...).
The two games use different random numbers, so the gardens differ; compare the look.
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont


def by_prefix(folder):
    return {f.split("_")[0]: os.path.join(folder, f) for f in sorted(os.listdir(folder)) if f.endswith(".png")}


def main():
    orig, port, out = sys.argv[1:4]
    os.makedirs(out, exist_ok=True)
    a, b = by_prefix(orig), by_prefix(port)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
    except OSError:
        font = ImageFont.load_default()
    for key in sorted(set(a) & set(b)):
        ia = Image.open(a[key]).convert("RGB").resize((1024, 640))
        ib = Image.open(b[key]).convert("RGB").resize((1024, 640))
        sheet = Image.new("RGB", (2048 + 16, 640 + 40), (18, 16, 24))
        sheet.paste(ia, (0, 40))
        sheet.paste(ib, (1024 + 16, 40))
        d = ImageDraw.Draw(sheet)
        d.text((10, 8), "original (pygame)", font=font, fill=(255, 214, 90))
        d.text((1024 + 26, 8), "browser port (PixiJS)", font=font, fill=(150, 220, 255))
        name = os.path.basename(b[key])
        path = os.path.join(out, "sbs_" + name)
        sheet.save(path)
        print(path)


if __name__ == "__main__":
    main()
