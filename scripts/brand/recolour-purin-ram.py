"""Recolour the Gemini croissant poses of the ram (docs/brand/purin-ram).

Usage: python3 scripts/brand/recolour-purin-ram.py \
  docs/brand/purin-ram/reference docs/brand/purin-ram/reference/croissant-colours \
  [docs/brand/purin-ram/variants]

The second path gets every variant. The optional third path gets the palettes
in KEPT: one folder for each palette with one image for each pose, a contact
sheet (sheet.jpg) and the colours (palettes.json).

The flat ram drawings: horns and body are separate grey fills,
bounded by black lines. Each fill keeps its anti-aliased edge by scaling the
new colour with the pixel's share of the fill."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

def hex_rgb(value: str) -> np.ndarray:
    return np.array([int(value[i : i + 2], 16) for i in (1, 3, 5)], float)


BONE = hex_rgb("#E2D5BC")  # README "Horn"
BEIGE = hex_rgb("#D9C2A0")  # light beige body
COFFEE = hex_rgb("#A47B5C")  # light coffee-brown fur
LIGHT_GREY = hex_rgb("#C2C6CC")  # light grey horn
SLATE = hex_rgb("#5D6876")  # slate grey fur
LIGHT_BROWN = hex_rgb("#AE8461")  # light brown horn (was #8B5E3C)
SAND = hex_rgb("#E6D3B3")  # beige fur, lighter than the horns
ESPRESSO = hex_rgb("#7D5C47")  # light espresso horn (was #3B2A22, then #5E4436)
LATTE = hex_rgb("#B39478")  # latte fur
CHARCOAL = hex_rgb("#8C8986")  # light grey horn (was #3A3836, then #5F5C59)
OAT = hex_rgb("#D6CEC2")  # oatmeal fur
MOCHA = hex_rgb("#9C7A5E")  # mocha fur of the traced ram drawing
WHITE = 245.0

VARIANTS = {
    "bone-horns": {"horn": BONE},
    "beige-body": {"body": BEIGE},
    "bone-horns-beige-body": {"horn": BONE, "body": BEIGE},
    # The palettes of 24 November 2026: horn colour, then fur colour.
    "original": {},
    "bone-horns-coffee-fur": {"horn": BONE, "body": COFFEE},
    "grey-horns-slate-fur": {"horn": LIGHT_GREY, "body": SLATE},
    "brown-horns-beige-fur": {"horn": LIGHT_BROWN, "body": SAND},
    "espresso-horns-latte-fur": {"horn": ESPRESSO, "body": LATTE},
    "charcoal-horns-oat-fur": {"horn": CHARCOAL, "body": OAT},
    "bone-horns-mocha-fur": {"horn": BONE, "body": MOCHA},
}

# The palettes that the owner kept on 24 November 2026, in sheet order.
KEPT = [
    "original",
    "brown-horns-beige-fur",
    "espresso-horns-latte-fur",
    "charcoal-horns-oat-fur",
    "bone-horns-mocha-fur",
]
POSES = ["gift", "hug", "bite", "up"]


EYE_LINE = 12  # px: the width of one closed-eye line, as one Gemini stroke


def single_line_eyes(rgb: np.ndarray) -> np.ndarray:
    """Gemini drew each closed eye as two overlapping strokes, which read as
    two lines. Find each eye (a wide black bar inside the grey fur) and redraw
    it as one straight line with round ends, as in the owner's drawing."""
    a = rgb.astype(float)
    L = a.mean(2)
    labels, _ = ndimage.label(L < 30)
    out = a.copy()
    h, w = L.shape
    scale = 4
    mask = Image.new("L", (w * scale, h * scale), 0)
    draw = ImageDraw.Draw(mask)
    for i, box in enumerate(ndimage.find_objects(labels), 1):
        bh = box[0].stop - box[0].start
        bw = box[1].stop - box[1].start
        if not (50 < bw < 140 and 12 < bh < 50 and bw > 2 * bh):
            continue
        comp = labels == i
        ring = ndimage.binary_dilation(comp, iterations=5) & ~ndimage.binary_dilation(comp, iterations=2)
        fur = float(np.median(L[ring]))
        if not 60 < fur < 110:  # horn texture lines sit in the darker horn
            continue
        ys, xs = np.nonzero(comp)
        centre = np.array([xs.mean(), ys.mean()])
        pts = np.stack([xs, ys], 1) - centre
        axis = np.linalg.svd(pts, full_matrices=False)[2][0]
        proj = (pts * axis).sum(1)
        r = EYE_LINE / 2
        ends = [centre + axis * (proj.min() + r), centre + axis * (proj.max() - r)]
        out[ndimage.binary_dilation(comp, iterations=3)] = fur
        (x0, y0), (x1, y1) = [(x * scale, y * scale) for x, y in ends]
        draw.line([(x0, y0), (x1, y1)], fill=255, width=int(EYE_LINE * scale))
        for x, y in ((x0, y0), (x1, y1)):
            draw.ellipse([x - r * scale, y - r * scale, x + r * scale, y + r * scale], fill=255)
    alpha = np.asarray(mask.resize((w, h), Image.LANCZOS), float)[..., None] / 255
    out = out * (1 - alpha) + 3.0 * alpha
    return np.clip(out, 0, 255).astype(np.uint8)


def recolour(rgb: np.ndarray, targets: dict) -> np.ndarray:
    a = rgb.astype(float)
    L = a.mean(2)
    lowsat = (a.max(2) - a.min(2)) < 18
    fill = lowsat & (L >= 18) & (L <= 140)
    labels, n = ndimage.label(fill)
    out = a.copy()
    for i in range(1, n + 1):
        comp = labels == i
        if comp.sum() < 300:
            continue
        core = L[comp & (L > 30) & (L < 110)]
        if core.size == 0:
            continue
        level = float(np.median(core))
        kind = "horn" if level < 62 else "body"
        if kind not in targets:
            continue
        T = targets[kind]
        # Light fringe next to the fill (e.g. a muzzle edge with no line).
        near = ndimage.binary_dilation(comp, iterations=3)
        fringe = near & ~fill & lowsat & (L > 140) & (L < 238)
        region = comp | fringe
        l = L[region]
        dark = np.clip(l / level, 0, 1)[:, None] * T
        t2 = np.clip((l - level) / (WHITE - level), 0, 1)[:, None]
        light = T + t2 * (WHITE - T)
        out[region] = np.where((l <= level)[:, None], dark, light)
    return np.clip(out, 0, 255).astype(np.uint8)


def rgb_hex(colour: np.ndarray) -> str:
    return "#" + "".join(f"{int(v):02X}" for v in colour)


def export_kept(out_dir: Path, kept_dir: Path) -> None:
    """Copy the KEPT palettes into a clean folder, with a sheet and colours."""
    colours = {}
    for name in KEPT:
        (kept_dir / name).mkdir(parents=True, exist_ok=True)
        for pose in POSES:
            data = (out_dir / f"ram-croissant-{pose}-{name}.jpg").read_bytes()
            (kept_dir / name / f"ram-croissant-{pose}.jpg").write_bytes(data)
        targets = VARIANTS[name]
        colours[name] = {
            "horn": rgb_hex(targets["horn"]) if "horn" in targets else "Gemini dark grey",
            "fur": rgb_hex(targets["body"]) if "body" in targets else "Gemini grey",
        }
    (kept_dir / "palettes.json").write_text(json.dumps(colours, indent=2) + "\n")
    contact_sheet(out_dir, kept_dir / "sheet.jpg")


def contact_sheet(out_dir: Path, sheet: Path, tile: int = 512) -> None:
    """One row for each palette in KEPT, one column for each pose."""
    gap, label = 8, 300
    font = ImageFont.load_default(size=26)
    width = label + len(POSES) * (tile + gap) + gap
    height = len(KEPT) * (tile + gap) + gap
    img = Image.new("RGB", (width, height), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    for r, name in enumerate(KEPT):
        y = gap + r * (tile + gap)
        draw.text((gap * 2, y + tile // 2), name.replace("-fur", " fur").replace("-horns-", " horns\n"),
                  fill=(40, 40, 40), font=font, anchor="lm")
        for c, pose in enumerate(POSES):
            src = Image.open(out_dir / f"ram-croissant-{pose}-{name}.jpg")
            img.paste(src.resize((tile, tile), Image.LANCZOS), (label + gap + c * (tile + gap), y))
    img.save(sheet, quality=90)


def main(src_dir: Path, out_dir: Path, kept_dir: Path | None) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for src in sorted(src_dir.glob("black-ram-croissant-*.jpg")):
        pose = src.stem.removeprefix("black-ram-croissant-")
        rgb = single_line_eyes(np.asarray(Image.open(src).convert("RGB")))
        for name, targets in VARIANTS.items():
            img = Image.fromarray(recolour(rgb, targets))
            img.save(out_dir / f"ram-croissant-{pose}-{name}.jpg", quality=92)
    if kept_dir is not None:
        export_kept(out_dir, kept_dir)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]) if len(sys.argv) > 3 else None)
