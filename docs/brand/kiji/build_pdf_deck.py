#!/usr/bin/env python3
"""Build the 16:9 Kiji Storyboard PDF deck (English or Japanese).

Page, page-label and figure numbers come from each page's position in the
manifest, so a slide can move without renumbering its text.

Uses local Hanken Grotesk woff2 fonts, the Kiji wordmark, the warm bakery
palette (#301D17 Espresso, #F0B141 Custard, #B54D1F Caramel, #FBF0DC Cream),
and Headless Chrome --print-to-pdf. Intentionally avoids CSS box-shadow blur
on .art-card so Chromium's Skia PDF exporter never emits grey bounding
rectangles in macOS PDFKit / Apple Preview.

Usage:
  python3 docs/brand/kiji/build_pdf_deck.py
  python3 docs/brand/kiji/build_pdf_deck.py \
      docs/brand/kiji/pdf_manifest.ja.json
"""

from __future__ import annotations

import argparse
import base64
import html
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

CHROME_CANDIDATES = [
    Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    Path("/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary"),
    Path("/Applications/Chromium.app/Contents/MacOS/Chromium"),
]


def find_chrome() -> str:
    for candidate in CHROME_CANDIDATES:
        if candidate.is_file():
            return str(candidate)
    for name in ("google-chrome", "chromium", "chromium-browser"):
        found = shutil.which(name)
        if found:
            return found
    raise FileNotFoundError("Google Chrome or Chromium not found for --print-to-pdf")


def data_uri(path: Path, mime: str) -> str:
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def image_mime(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix in (".jpg", ".jpeg"):
        return "image/jpeg"
    if suffix == ".png":
        return "image/png"
    if suffix == ".webp":
        return "image/webp"
    if suffix == ".svg":
        return "image/svg+xml"
    raise ValueError(f"Unsupported image suffix: {path}")


def build_font_css(fonts_dir: Path) -> str:
    weights = [300, 400, 500, 600, 700]
    rules: list[str] = []
    for weight in weights:
        woff2 = fonts_dir / f"hanken-grotesk-latin-{weight}-normal.woff2"
        if not woff2.is_file():
            raise FileNotFoundError(f"Missing Hanken Grotesk weight {weight}: {woff2}")
        uri = data_uri(woff2, "font/woff2")
        rules.append(
            f"""@font-face {{
  font-family: "Hanken Grotesk";
  font-style: normal;
  font-weight: {weight};
  src: url("{uri}") format("woff2");
}}"""
        )
    return "\n".join(rules)


def apply_brand_overrides(manifest: dict, args: argparse.Namespace) -> dict:
    data = json.loads(json.dumps(manifest))
    brand = data["brand"]
    replacements: list[tuple[str, str]] = []

    if args.product_name and args.product_name != brand["product"]:
        replacements.append((brand["product"], args.product_name))
        brand["product"] = args.product_name
    if args.brand_name and args.brand_name != brand["company"]:
        old_co = brand["company"]
        new_co = args.brand_name
        replacements.extend(
            [
                (f"{old_co} Checkout", f"{new_co} Checkout"),
                (f"{old_co} Gantry", f"{new_co} Gantry"),
                (f"{old_co} Mitten", f"{new_co} Mitten"),
                (old_co, new_co),
            ]
        )
        brand["company"] = new_co
        brand["checkout"] = f"{new_co} Checkout"
        brand["gantry"] = f"{new_co} Gantry"
        brand["mitten"] = f"{new_co} Mitten"
    if args.host:
        brand["host"] = args.host
    if args.wordmark:
        brand["wordmark_svg"] = str(args.wordmark)
    if args.fonts_dir:
        brand["fonts_dir"] = str(args.fonts_dir)

    if replacements:
        def replace_text(val: object) -> object:
            if isinstance(val, str):
                out = val
                for src, dst in replacements:
                    out = out.replace(src, dst)
                return out
            if isinstance(val, list):
                return [replace_text(item) for item in val]
            if isinstance(val, dict):
                return {k: replace_text(v) for k, v in val.items()}
            return val

        data["pages"] = replace_text(data["pages"])
        data["deck"]["title"] = replace_text(data["deck"]["title"])

    return data


def esc(text: str) -> str:
    return html.escape(text, quote=True)


def render_page(
    page: dict,
    number: int,
    total_pages: int,
    brand: dict,
    deck: dict,
    wordmark_html: str,
    base_dir: Path,
) -> str:
    """Render one slide. Page, label and figure numbers come from the page position."""
    num = f"{number:02d}"
    tot = f"{total_pages:02d}"
    host = esc(brand["host"])
    product = esc(brand["product"])
    tagline = esc(brand["tagline"])
    foot_brand = product if host.lower() == brand["company"].lower() else f"{host} · {product}"
    kicker = esc(page["kicker"])
    headline = esc(page["headline"])
    body = esc(page["body"])
    tone = esc(page.get("tone", "custard"))
    page_label = esc(
        deck.get("page_label_format", "Page {num} · {label}").format(
            num=num, label=page.get("pitch_label", "")
        )
    )
    caption = (
        esc(deck.get("caption_format", "Fig. {num} — {caption}").format(num=num, caption=page["caption"]))
        if page.get("caption")
        else ""
    )
    pitch_badge = (
        f'<span class="pitch-pill"><span class="pitch-dot"></span>'
        f'{esc(deck.get("pitch_badge_label", "6-SLIDE WEB CUT"))}</span>'
        if page.get("pitch_cut_6")
        else f'<span class="slide-meta">{page_label}</span>'
    )

    def art(variant: str, with_caption: bool) -> str:
        img_path = (base_dir / page["image"]).resolve()
        if not img_path.is_file():
            raise FileNotFoundError(f"Missing slide illustration: {img_path}")
        img_uri = data_uri(img_path, image_mime(img_path))
        figcaption = f'\n  <figcaption class="art-caption">{caption}</figcaption>' if with_caption else ""
        return f"""<figure class="art-frame art-frame--{variant}">
  <div class="art-card art-card--{variant}">
    <img src="{img_uri}" alt="{esc(page['id'])}" />
  </div>{figcaption}
</figure>"""

    def slide(variant: str, stage_html: str, foot_left: str, foot_right: str) -> str:
        return f"""<section class="slide slide--{variant}">
  <header class="topbar">
    <div class="topbar__left">
      {wordmark_html}
      <span class="topbar__sep">/</span>
      <span class="topbar__layer">{esc(page["layer"])}</span>
    </div>
    <div class="topbar__right">
      {pitch_badge}
      <span class="page-num">{num} / {tot}</span>
    </div>
  </header>

  {stage_html}

  <footer class="footbar">
    <span>{foot_left}</span>
    <span>{foot_right}</span>
  </footer>
</section>"""

    def cards(items: list[dict], kind: str, fields: tuple[str, ...]) -> str:
        return "".join(
            f'<div class="{kind}{" " + kind + "--" + esc(item["variant"]) if item.get("variant") else ""}">'
            + "".join(
                f'<div class="{kind}__{field}">{esc(item[field])}</div>'
                for field in fields
                if item.get(field)
            )
            + "</div>"
            for item in items
        )

    layout = page.get("layout", "split")

    if layout == "cover":
        pills_html = "".join(
            f'<span class="cover-chip">{esc(pill)}</span>' for pill in page.get("pills", [])
        )
        stage = f"""<div class="cover-stage">
    <div class="cover-copy">
      <p class="kicker">{kicker}</p>
      <h1 class="cover-title">{headline}</h1>
      <p class="cover-body">{body}</p>
      <div class="cover-chips">{pills_html}</div>
    </div>
    {art("cover", with_caption=True)}
  </div>"""
        return slide("cover", stage, foot_brand, tagline)

    if layout in ("close", "economics"):
        if layout == "close":
            copy = f"""<p class="kicker">{kicker}</p>
        <h2 class="close-title">{headline}</h2>
        <p class="close-body">{body}</p>"""
            grid = f'<div class="outcomes-grid">{cards(page.get("outcomes", []), "outcome-card", ("title", "detail"))}</div>'
        else:
            copy = f"""<span class="tone-badge tone-badge--{tone}">{kicker}</span>
        <h2 class="econ-title">{headline}</h2>
        <p class="econ-body">{body}</p>"""
            grid = f'<div class="metrics-grid">{cards(page.get("metrics", []), "metric-card", ("value", "label", "detail"))}</div>'
        stage = f"""<div class="close-stage">
    <div class="close-top">
      {art("close", with_caption=False)}
      <div class="close-copy">
        {copy}
      </div>
    </div>
    {grid}
  </div>"""
        return slide(layout, stage, f"{foot_brand} · {tagline}", caption)

    if layout == "modules":
        stage = f"""<div class="modules-stage">
    <div class="editorial-col">
      <span class="tone-badge tone-badge--{tone}">{kicker}</span>
      <h2 class="split-title">{headline}</h2>
      <p class="split-body">{body}</p>
    </div>
    <div class="modules-grid">{cards(page.get("modules", []), "module-card", ("group", "name", "detail"))}</div>
  </div>"""
        return slide("modules", stage, foot_brand, page_label)

    facts_html = "".join(
        f"""<div class="fact-row">
  <span class="fact-row__label">{esc(fact['label'])}</span>
  <span class="fact-row__value">{esc(fact['value'])}</span>
</div>"""
        for fact in page.get("facts", [])
    )
    stage = f"""<div class="split-stage">
    {art("split", with_caption=True)}

    <aside class="editorial-col">
      <span class="tone-badge tone-badge--{tone}">{kicker}</span>
      <h2 class="split-title">{headline}</h2>
      <p class="split-body">{body}</p>
      <div class="facts-list">{facts_html}</div>
    </aside>
  </div>"""
    return slide("split", stage, foot_brand, page_label)


def build_html(manifest: dict, base_dir: Path) -> str:
    brand = manifest["brand"]
    deck = manifest["deck"]
    width_in = deck.get("page_width_in", 16)
    height_in = deck.get("page_height_in", 9)

    fonts_dir = (base_dir / brand["fonts_dir"]).resolve()
    font_css = build_font_css(fonts_dir)

    wordmark_svg = brand.get("wordmark_svg") or ""
    mark_svg = brand.get("mark_svg") or ""
    if mark_svg:
        mark_path = (base_dir / mark_svg).resolve()
        if not mark_path.is_file():
            raise FileNotFoundError(f"Missing mark SVG: {mark_path}")
        svg_text = mark_path.read_text(encoding="utf-8").replace(
            "currentColor", "#301D17"
        )
        mark_uri = (
            "data:image/svg+xml;base64,"
            + base64.b64encode(svg_text.encode("utf-8")).decode("ascii")
        )
        wordmark_html = (
            f'<span class="kiji-lockup">'
            f'<img class="kiji-lockup__mark" src="{mark_uri}" alt="" />'
            f'<span class="kiji-lockup__text">{esc(brand["company"].upper())}</span>'
            f'</span>'
        )
    elif wordmark_svg:
        wordmark_path = (base_dir / wordmark_svg).resolve()
        if not wordmark_path.is_file():
            raise FileNotFoundError(f"Missing wordmark SVG: {wordmark_path}")
        if wordmark_path.suffix.lower() == ".svg":
            svg_text = wordmark_path.read_text(encoding="utf-8").replace(
                "currentColor", "#301D17"
            )
            wordmark_uri = (
                "data:image/svg+xml;base64,"
                + base64.b64encode(svg_text.encode("utf-8")).decode("ascii")
            )
        else:
            wordmark_uri = data_uri(wordmark_path, image_mime(wordmark_path))
        wordmark_html = f'<img class="wordmark" src="{wordmark_uri}" alt="{esc(brand["company"])}" />'
    else:
        wordmark_html = f'<span class="wordmark-text">{esc(brand["company"].lower())}</span>'

    pages = manifest["pages"]
    lang = esc(deck.get("lang", "en"))
    slides_html = "\n".join(
        render_page(page, number, len(pages), brand, deck, wordmark_html, base_dir)
        for number, page in enumerate(pages, start=1)
    )

    return f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8" />
<title>{esc(deck['title'])}</title>
<style>
{font_css}

@page {{
  size: {width_in}in {height_in}in;
  margin: 0;
}}

* {{
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}}

/* Warm bakery palette: Espresso #301D17 · Custard #F0B141 · Caramel #B54D1F · Cream #FBF0DC */
html, body {{
  width: {width_in}in;
  background: #FDF9F2;
  color: #301D17;
  font-family: "Hanken Grotesk", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-font-smoothing: antialiased;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}}

html[lang="ja"] body {{
  font-feature-settings: "palt" 1;
}}

html[lang="ja"] .cover-title {{
  font-size: 38px;
  line-height: 1.24;
  letter-spacing: -0.015em;
  word-break: auto-phrase;
  line-break: strict;
}}

html[lang="ja"] .split-title {{
  font-size: 27px;
  line-height: 1.28;
  letter-spacing: -0.015em;
  word-break: auto-phrase;
  line-break: strict;
}}

html[lang="ja"] .close-title,
html[lang="ja"] .econ-title {{
  font-size: 30px;
  line-height: 1.26;
  letter-spacing: -0.015em;
  word-break: auto-phrase;
  line-break: strict;
}}

html[lang="ja"] .cover-body,
html[lang="ja"] .split-body,
html[lang="ja"] .close-body,
html[lang="ja"] .econ-body {{
  font-size: 14.5px;
  line-height: 1.72;
  line-break: strict;
}}

html[lang="ja"] .fact-row {{
  grid-template-columns: 124px 1fr;
}}

html[lang="ja"] .fact-row__label {{
  letter-spacing: 0.04em;
  text-transform: none;
}}

html[lang="ja"] .fact-row__value {{
  font-size: 13px;
  line-height: 1.55;
}}

html[lang="ja"] .metric-card__value {{
  font-size: 18px;
}}

.slide {{
  width: {width_in}in;
  height: {height_in}in;
  background: #FDF9F2;
  padding: 0.44in 0.56in 0.36in;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  page-break-after: always;
  break-after: page;
  overflow: hidden;
  position: relative;
}}

.slide:last-child {{
  page-break-after: auto;
  break-after: auto;
}}

/* Top bar */
.topbar {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 0.16in;
  border-bottom: 1px solid #EAE0D0;
  flex: 0 0 auto;
}}

.topbar__left {{
  display: flex;
  align-items: center;
  gap: 12px;
}}

.wordmark {{
  height: 26px;
  width: auto;
  display: block;
}}

.wordmark-text {{
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1;
  color: #301D17;
}}

.kiji-lockup {{
  display: inline-flex;
  align-items: center;
  gap: 8px;
}}

.kiji-lockup__mark {{
  width: 22px;
  height: 22px;
  display: block;
  flex: 0 0 auto;
}}

.kiji-lockup__text {{
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1;
  color: #301D17;
}}

.topbar__sep {{
  color: #CFC1AE;
  font-size: 13px;
  font-weight: 400;
}}

.topbar__layer {{
  font-size: 12.5px;
  font-weight: 500;
  color: #69584C;
  letter-spacing: -0.01em;
}}

.topbar__right {{
  display: flex;
  align-items: center;
  gap: 14px;
}}

.pitch-pill {{
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #FBF0DC;
  border: 1px solid #EED6AE;
  color: #8E3A14;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}}

.pitch-dot {{
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #F0B141;
}}

.slide-meta {{
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #8E7B6D;
}}

.page-num {{
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: #301D17;
  font-variant-numeric: tabular-nums;
}}

/* Artwork card — strictly NO CSS box-shadow blur (avoids Skia PDFKit grey boxes) */
.art-frame {{
  margin: 0;
  display: flex;
  flex-direction: column;
}}

.art-card {{
  width: 100%;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid #E3D5C0;
  background: #FDF9F2;
  box-shadow: none;
}}

.art-card img {{
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}}

.art-caption {{
  margin-top: 10px;
  font-size: 11.5px;
  font-weight: 400;
  color: #7D6B5E;
  letter-spacing: -0.005em;
}}

/* Cover layout — full uncropped 16:9 artwork paired with display title */
.cover-stage {{
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: 0.92fr 1.55fr;
  gap: 0.48in;
  align-items: center;
  padding: 0.22in 0 0.14in;
  min-height: 0;
}}

.art-card--cover {{
  aspect-ratio: 16 / 9;
}}

.cover-copy {{
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}}

.kicker {{
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #B54D1F;
  margin-bottom: 14px;
}}

.cover-title {{
  font-size: 46px;
  font-weight: 500;
  line-height: 1.06;
  letter-spacing: -0.036em;
  color: #301D17;
  margin-bottom: 20px;
}}

.cover-body {{
  font-size: 16px;
  font-weight: 400;
  line-height: 1.6;
  color: #4F3E35;
  margin-bottom: 26px;
}}

.cover-chips {{
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}}

.cover-chip {{
  padding: 5px 11px;
  border-radius: 999px;
  background: #FBF0DC;
  border: 1px solid #EBDAC0;
  font-size: 11.5px;
  font-weight: 500;
  color: #301D17;
}}

/* Split storyboard layout */
.split-stage {{
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: 1.58fr 1fr;
  gap: 0.44in;
  align-items: center;
  padding: 0.22in 0 0.14in;
  min-height: 0;
}}

.art-card--split {{
  aspect-ratio: 16 / 9;
}}

.editorial-col {{
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}}

.tone-badge {{
  display: inline-block;
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  margin-bottom: 16px;
}}

.tone-badge--custard {{
  background: #FBF0DC;
  color: #8E3A14;
}}

.tone-badge--caramel {{
  background: #FAE8DC;
  color: #9A3D17;
}}

.tone-badge--evergreen {{
  background: #E4F0EB;
  color: #2F5C52;
}}

.tone-badge--amber {{
  background: #FBF0DC;
  color: #8E3A14;
}}

.split-title {{
  font-size: 32px;
  font-weight: 500;
  line-height: 1.13;
  letter-spacing: -0.032em;
  color: #301D17;
  margin-bottom: 16px;
}}

.split-body {{
  font-size: 15px;
  font-weight: 400;
  line-height: 1.6;
  color: #4F3E35;
  margin-bottom: 24px;
}}

.facts-list {{
  width: 100%;
  border-top: 1px solid #E8DCCB;
}}

.fact-row {{
  display: grid;
  grid-template-columns: 118px 1fr;
  gap: 14px;
  padding: 12px 0;
  border-bottom: 1px solid #EFE5D6;
  align-items: baseline;
}}

.fact-row__label {{
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #7D6B5E;
}}

.fact-row__value {{
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.42;
  color: #301D17;
}}

/* Close & economics layouts */
.close-stage {{
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.3in;
  padding: 0.22in 0 0.14in;
  min-height: 0;
}}

.close-top {{
  display: grid;
  grid-template-columns: 1.45fr 1fr;
  gap: 0.44in;
  align-items: center;
}}

.art-card--close {{
  aspect-ratio: 16 / 9;
}}

.close-title,
.econ-title {{
  font-size: 34px;
  font-weight: 500;
  line-height: 1.12;
  letter-spacing: -0.034em;
  color: #301D17;
  margin-bottom: 16px;
}}

.close-body,
.econ-body {{
  font-size: 15px;
  font-weight: 400;
  line-height: 1.6;
  color: #4F3E35;
}}

.outcomes-grid,
.metrics-grid {{
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
}}

.outcome-card,
.metric-card {{
  background: #FBF4E8;
  border: 1px solid #EADCC8;
  border-radius: 10px;
  padding: 16px 18px;
}}

.outcome-card__title {{
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: #301D17;
  margin-bottom: 4px;
}}

.outcome-card__detail {{
  font-size: 12.5px;
  font-weight: 400;
  line-height: 1.45;
  color: #69584C;
}}

.metric-card__value {{
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: #B54D1F;
  margin-bottom: 4px;
}}

.metric-card__label {{
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: #301D17;
  margin-bottom: 4px;
}}

.metric-card__detail {{
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  color: #69584C;
}}

/* Modules layout — cards without artwork. A card's "variant" sets its look:
   "key" is the conclusion (custard fill), "later" is not built yet (dashed edge). */
.modules-stage {{
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: 1fr 1.55fr;
  gap: 0.48in;
  align-items: center;
  padding: 0.22in 0 0.14in;
  min-height: 0;
}}

.modules-grid {{
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}}

.module-card {{
  background: #FBF4E8;
  border: 1px solid #EADCC8;
  border-radius: 10px;
  padding: 14px 18px;
}}

/* With an odd number of cards, the last card spans the full row. */
.modules-grid > .module-card:last-child:nth-child(odd) {{
  grid-column: 1 / -1;
}}

.module-card--later {{
  background: #FDF9F2;
  border: 1px dashed #D3BFA4;
}}

.module-card--key {{
  background: #FBF0DC;
  border: 1px solid #F0B141;
}}

.module-card__group {{
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #B54D1F;
  margin-bottom: 4px;
}}

.module-card__name {{
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: #301D17;
  margin-bottom: 4px;
}}

.module-card__detail {{
  font-size: 12.5px;
  font-weight: 400;
  line-height: 1.45;
  color: #69584C;
}}

html[lang="ja"] .module-card__group {{
  letter-spacing: 0.04em;
  text-transform: none;
}}

html[lang="ja"] .module-card__detail {{
  line-height: 1.55;
  line-break: strict;
}}

/* Footer */
.footbar {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 0.14in;
  border-top: 1px solid #EAE0D0;
  font-size: 11px;
  font-weight: 400;
  color: #8E7B6D;
  flex: 0 0 auto;
}}
</style>
</head>
<body>
{slides_html}
</body>
</html>
"""


def main() -> None:
    script_dir = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(description="Build 16:9 Kiji Storyboard PDF deck.")
    parser.add_argument(
        "manifest",
        nargs="?",
        default=str(script_dir / "pdf_manifest.json"),
        help="Path to pdf_manifest.json",
    )
    parser.add_argument(
        "output",
        nargs="?",
        default=None,
        help="Output PDF path (defaults to kiji_storyboard.pdf or kiji_storyboard_ja.pdf)",
    )
    parser.add_argument("--brand-name", help="Override company name (e.g. Kiji)")
    parser.add_argument("--product-name", help="Override product name (e.g. Kiji Pantry)")
    parser.add_argument("--host", help="Override host footer (e.g. kiji.sh)")
    parser.add_argument("--wordmark", help="Override wordmark SVG path")
    parser.add_argument("--fonts-dir", help="Override Hanken Grotesk fonts directory")
    parser.add_argument("--keep-html", help="Optional path to save generated HTML")
    args = parser.parse_args()

    manifest_path = Path(args.manifest).resolve()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest = apply_brand_overrides(manifest, args)

    if args.output:
        output_path = Path(args.output).resolve()
    else:
        lang = manifest.get("deck", {}).get("lang", "en")
        default_name = (
            "kiji_storyboard_ja.pdf"
            if lang == "ja"
            else "kiji_storyboard.pdf"
        )
        output_path = (script_dir / default_name).resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)

    html_doc = build_html(manifest, manifest_path.parent)
    chrome = find_chrome()

    with tempfile.TemporaryDirectory(prefix="pantry_deck_") as tmp:
        html_path = Path(tmp) / "deck.html"
        html_path.write_text(html_doc, encoding="utf-8")
        if args.keep_html:
            Path(args.keep_html).write_text(html_doc, encoding="utf-8")

        cmd = [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--run-all-compositor-stages-before-draw",
            "--virtual-time-budget=10000",
            "--no-pdf-header-footer",
            f"--print-to-pdf={output_path}",
            html_path.as_uri(),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode != 0 or not output_path.is_file():
            raise RuntimeError(
                f"Chrome print-to-pdf failed ({result.returncode}): {result.stderr}"
            )

    size_mb = output_path.stat().st_size / (1024 * 1024)
    print(f"Built {output_path} ({size_mb:.2f} MB, {len(manifest['pages'])} pages)")


if __name__ == "__main__":
    main()
