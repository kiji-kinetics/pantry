"""Trace the Purin crow mark from its source image into clean cubic curves.

Run from the repository root:
    python3 scripts/brand/trace-purin-crow.py

Reads   docs/brand/purin-crow/source.jpg  (1024 x 1024, six flat colours)
Writes  docs/brand/purin-crow/paths.json  (units: the 1024 pixels of the image)

Then run `node scripts/brand/build-purin-crow.mjs` to build the SVG files and
the icon pack from the curves.

Needs Pillow, numpy, scipy and contourpy.

The trace changes no shape. It makes the pixel wobble of each edge smooth, and
the eye becomes two true circles. The image has six flat colours, and three
numbers split them: chroma finds the pudding, green finds the caramel in it,
and luminance splits the ink, the beak, the feet and the cream ground.
"""

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from curve_fit import corners, outlines, paths_json

SOURCE = "docs/brand/purin-crow/source.jpg"
OUTPUT = "docs/brand/purin-crow/paths.json"
UP = 2  # the image is small, so the masks have two pixels for each pixel
TOLERANCE = 0.5
# How far the smoothing reaches along an edge, in image pixels. Corners stay.
CALM = 3.0
# The measured luminance of each colour: ink 29, beak 75, feet 143, cream 229.
# Each limit is the middle of two colours.
INK_BEAK, BEAK_CREAM = 52, 152
INK_FEET, FEET_CREAM = 86, 186
INK_CREAM, BEAK_FEET = 129, 109


def disk(r):
    return np.hypot(*np.mgrid[-r : r + 1, -r : r + 1]) <= r


def clean(mask, least=400):
    """The mask with no part smaller than `least` pixels."""
    lab, n = ndi.label(mask)
    sizes = ndi.sum(mask, lab, range(1, n + 1))
    return np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= least])


def grown(core, within, r):
    """The core, grown back by r pixels, but only inside `within`."""
    return ndi.binary_dilation(core, structure=disk(r)) & within


def sharp(p):
    """The true corners of an outline. A small round tip, such as a toe, is not one."""
    return corners(p, k=4, threshold=62)


def eye_circles(ink):
    """The eye as two circles, and the ink with the eye filled.

    The cream ring is the hole in the ink that has an island of ink in it.
    Returns [cx, cy, r] of the ring, then [cx, cy, r] of the pupil.
    """
    holes, n = ndi.label(ndi.binary_fill_holes(ink) & ~ink)
    for i in range(1, n + 1):
        hole = holes == i
        full = ndi.binary_fill_holes(hole)
        island = full & ~hole
        if island.sum() <= 2000:
            continue
        circles = []
        for part in (full, island):
            ys, xs = np.nonzero(part)
            circles += [
                (xs.mean() + 0.5) / UP,
                (ys.mean() + 0.5) / UP,
                np.sqrt(part.sum() / np.pi) / UP,
            ]
        return [round(float(v), 1) for v in circles], ink | full
    raise SystemExit("The trace found no eye in the ink.")


def main():
    im = Image.open(SOURCE).convert("RGB")
    im = im.resize((im.width * UP, im.height * UP), Image.LANCZOS)
    a = ndi.gaussian_filter(np.asarray(im).astype(float), (1.0, 1.0, 0))
    lum, green = a.mean(-1), a[..., 1]
    chroma = a.max(-1) - a.min(-1)

    pudding = ndi.binary_fill_holes(clean(chroma > 100))
    caramel = clean(pudding & (green < 125), 200)
    plain = ~ndi.binary_dilation(pudding, structure=disk(3))

    # The mid greys are the beak and the feet. An edge between ink and cream
    # is also mid grey, but it is thin, so an opening removes it.
    mid = plain & (lum > INK_BEAK) & (lum < FEET_CREAM)
    lab, n = ndi.label(clean(ndi.binary_opening(mid, structure=disk(5)), 800))
    beak = np.zeros_like(mid)
    feet = np.zeros_like(mid)
    for i in range(1, n + 1):
        part = lab == i
        if lum[part].mean() < BEAK_FEET:
            beak |= grown(part, plain & (lum > INK_BEAK) & (lum < BEAK_CREAM), 6)
        else:
            feet |= grown(part, plain & (lum > INK_FEET) & (lum < FEET_CREAM), 6)
    # The ink lies below the beak and a little below the feet, so no seam shows.
    dark = clean(plain & (lum < INK_CREAM) & ~feet)
    ink = dark | beak | (ndi.binary_dilation(dark, structure=disk(4)) & feet)
    eye, ink = eye_circles(ink)
    # The caramel reaches a little past the rim; the SVG clips it to the pudding.
    caramel_out = caramel | (
        ndi.binary_dilation(caramel, structure=disk(6))
        & ~ndi.binary_erosion(pudding, structure=disk(6))
    )

    def fit(mask):
        return outlines(mask, 1 / UP, TOLERANCE, sharp, CALM)

    ys, xs = np.nonzero(ink | feet | pudding)
    bbox = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    out = {
        "note": "Traced from source.jpg by scripts/brand/trace-purin-crow.py."
        " Units: the 1024 pixels of the image.",
        "bbox": [round(float(v) / UP, 1) for v in bbox],
        "eye": eye,
        "ink": fit(ink),
        "beak": fit(beak),
        "feet": fit(feet),
        "pudding": fit(pudding)[0],
        "caramel": fit(caramel_out),
    }
    with open(OUTPUT, "w") as handle:
        handle.write(paths_json(out))
    curves = {k: sum(d.count("C") for d in out[k]) for k in ("ink", "beak", "feet")}
    print(f"wrote {OUTPUT}: eye {eye}, curves {curves}")


if __name__ == "__main__":
    main()
