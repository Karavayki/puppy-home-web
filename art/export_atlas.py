#!/usr/bin/env python3
"""Bake every sprite with the original numpy ray-caster and pack them into PNG atlas pages.

    python3 art/export_atlas.py            # writes public/sprites/atlas-*.png and atlas.json

Only needs numpy and Pillow (no pygame). The art code in art/pup/ is copied
unchanged from the original puppy-home repo, so the browser game shows exactly
the same pixels. Run it again only when the models change.
"""
import json
import os
import sys
import time
from multiprocessing import Pool

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from pup import bake, models  # noqa: E402

OUT = os.path.join(HERE, "..", "public", "sprites")
PAGE = 2048
PAD = 2


def trim(img):
    """Crop to the non-transparent box; returns (crop, x0, y0)."""
    a = img[:, :, 3]
    ys, xs = np.nonzero(a)
    if len(xs) == 0:
        return img[:1, :1], 0, 0
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    return img[y0:y1, x0:x1], int(x0), int(y0)


def pack(items):
    """Shelf packing, tallest first. items: list of (key, w, h). Returns key -> (page, x, y)."""
    order = sorted(items, key=lambda it: (-it[2], -it[1]))
    pos = {}
    page, x, y, shelf = 0, PAD, PAD, 0
    for key, w, h in order:
        if x + w + PAD > PAGE:
            x, y, shelf = PAD, y + shelf + PAD, 0
        if y + h + PAD > PAGE:
            page, x, y, shelf = page + 1, PAD, PAD, 0
        pos[key] = (page, x, y)
        x += w + PAD
        shelf = max(shelf, h)
    return pos, page + 1


def main():
    t0 = time.time()
    tasks = bake._task_list()
    out = {}
    with Pool(max(1, os.cpu_count() or 1)) as pool:
        for i, (task, img, anchor, meta) in enumerate(pool.imap(bake._render, tasks, chunksize=4)):
            out[task] = (img, anchor, meta)
            if i % 100 == 0:
                print("%d/%d  %.0fs" % (i, len(tasks), time.time() - t0), flush=True)
    crops = {}
    for k, (img, anchor, meta) in out.items():
        crop, x0, y0 = trim(img)
        crops[k] = (crop, x0, y0, img.shape[1], img.shape[0])
    pos, n_pages = pack([(k, c[0].shape[1], c[0].shape[0]) for k, c in crops.items()])
    pages = [np.zeros((PAGE, PAGE, 4), np.uint8) for _ in range(n_pages)]
    frames = {}
    for k, (crop, x0, y0, w, h) in crops.items():
        pg, x, y = pos[k]
        ch, cw = crop.shape[:2]
        pages[pg][y:y + ch, x:x + cw] = crop
        img, anchor, meta = out[k]
        rec = dict(p=pg, x=x, y=y, w=cw, h=ch, ox=x0, oy=y0, sw=w, sh=h,
                   ax=float(anchor[0]), ay=float(anchor[1]))
        if meta.get("eyes"):
            rec["eyes"] = [[float(c) for c in pt] for pt in meta["eyes"]]
        frames["/".join(str(v) for v in k)] = rec
    os.makedirs(OUT, exist_ok=True)
    # trim the last page's unused height to save bytes
    names = []
    for i, pg in enumerate(pages):
        used = max((f["y"] + f["h"] for f in frames.values() if f["p"] == i), default=1) + PAD
        h = PAGE if i < n_pages - 1 else min(PAGE, int(2 ** np.ceil(np.log2(used))))
        name = "atlas-%d.png" % i
        Image.fromarray(pg[:h]).save(os.path.join(OUT, name), optimize=True)
        names.append(dict(file=name, w=PAGE, h=h))
    coats = [list(c.eye) for c in models.COATS]
    with open(os.path.join(OUT, "atlas.json"), "w") as fh:
        json.dump(dict(pages=names, frames=frames, coat_eyes=coats), fh, separators=(",", ":"))
    print("%d sprites on %d pages in %.0fs" % (len(frames), n_pages, time.time() - t0))


if __name__ == "__main__":
    main()
