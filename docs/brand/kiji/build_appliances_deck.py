#!/usr/bin/env python3
"""Build the 16:9 bilingual Kiji Bakery Cafe Appliances PDF deck.

Reproduces the 13-page Japanese + English appliance & CapEx reference deck
from docs/brand/kiji/appliances_manifest.json and docs/brand/kiji/appliances-images/.
Uses local Hanken Grotesk woff2 fonts, Hiragino Mincho/Sans for Japanese,
the Kiji geometric SVG mark, and Headless Chrome --print-to-pdf.
Intentionally avoids CSS box-shadow blur so macOS PDFKit / Apple Preview
never emits grey bounding rectangles.

Usage:
  python3 docs/brand/kiji/build_appliances_deck.py
  python3 docs/brand/kiji/build_appliances_deck.py --output output/custom.pdf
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


def esc(text: str) -> str:
    return html.escape(text, quote=True)


def esc_multiline(text: str) -> str:
    return "<br />".join(esc(line) for line in text.split("\n"))


def build_kiji_lockup(brand: dict, base_dir: Path) -> str:
    mark_path = (base_dir / brand["mark_svg"]).resolve()
    if not mark_path.is_file():
        raise FileNotFoundError(f"Missing mark SVG: {mark_path}")
    svg_text = mark_path.read_text(encoding="utf-8").replace("currentColor", "#1B2430")
    mark_uri = (
        "data:image/svg+xml;base64,"
        + base64.b64encode(svg_text.encode("utf-8")).decode("ascii")
    )
    return (
        f'<span class="kiji-lockup">'
        f'<img class="kiji-lockup__mark" src="{mark_uri}" alt="" />'
        f'<span class="kiji-lockup__text">{esc(brand["company"].upper())}</span>'
        f"</span>"
    )


def render_footer(
    categories: list[dict], active_category: str | None, number: int, total: int
) -> str:
    items_html: list[str] = []
    for cat in categories:
        active_cls = " nav-item--active" if cat["id"] == active_category else ""
        en_html = f'<span class="nav-item__en">{esc(cat["en"])}</span>' if cat.get("en") else ""
        items_html.append(
            f'<div class="nav-item{active_cls}">'
            f'<span class="nav-item__bar"></span>'
            f'<span class="nav-item__ja">{esc(cat["ja"])}</span>'
            f"{en_html}"
            f"</div>"
        )
    return (
        '<footer class="slide-footer">'
        f'<div class="nav-strip">{"".join(items_html)}</div>'
        f'<div class="page-counter">{number:02d} / {total:02d}</div>'
        "</footer>"
    )


def render_bullets(bullets: list[dict]) -> str:
    rows = []
    for item in bullets:
        rows.append(
            '<li class="bilingual-bullet">'
            f'<div class="bilingual-bullet__ja">{esc(item["ja"])}</div>'
            f'<div class="bilingual-bullet__en">{esc(item["en"])}</div>'
            "</li>"
        )
    return f'<ul class="bullet-list">{"".join(rows)}</ul>'


def render_info_box(items: list[dict]) -> str:
    if not items:
        return ""
    cols_cls = " info-box--two" if len(items) >= 2 else ""
    cols = []
    for col in items:
        cols.append(
            '<div class="info-col">'
            f'<div class="info-col__label">{esc(col["label"])}</div>'
            f'<div class="info-col__ja">{esc(col["ja"])}</div>'
            f'<div class="info-col__en">{esc(col["en"])}</div>'
            "</div>"
        )
    return f'<div class="info-box{cols_cls}">{"".join(cols)}</div>'


def render_slide(
    slide: dict,
    number: int,
    total: int,
    categories: list[dict],
    lockup_html: str,
    base_dir: Path,
) -> str:
    layout = slide["layout"]
    footer_html = render_footer(categories, slide.get("category"), number, total)

    if layout == "cover":
        img_path = (base_dir / slide["image"]).resolve()
        if not img_path.is_file():
            raise FileNotFoundError(f"Missing slide image: {img_path}")
        img_uri = data_uri(img_path, image_mime(img_path))
        return f"""<section class="slide slide--cover">
  <div class="cover-left">
    <div class="cover-brand">{lockup_html}</div>
    <div class="cover-center">
      <div class="cover-kicker-ja">{esc(slide["kicker_ja"])}</div>
      <div class="cover-kicker-en">{esc(slide["kicker_en"])}</div>
      <h1 class="cover-title-ja">{esc_multiline(slide["title_ja"])}</h1>
      <p class="cover-title-en">{esc(slide["title_en"])}</p>
      <p class="cover-lead-ja">{esc(slide["lead_ja"])}</p>
      <p class="cover-lead-en">{esc(slide["lead_en"])}</p>
    </div>
    {footer_html}
  </div>
  <div class="photo-pane">
    <img src="{img_uri}" alt="{esc(slide['id'])}" />
  </div>
</section>"""

    if layout == "split-photo":
        img_path = (base_dir / slide["image"]).resolve()
        if not img_path.is_file():
            raise FileNotFoundError(f"Missing slide image: {img_path}")
        img_uri = data_uri(img_path, image_mime(img_path))
        bullets_html = render_bullets(slide.get("bullets", []))
        info_html = render_info_box(slide.get("info_box", []))
        return f"""<section class="slide slide--split">
  <div class="photo-pane">
    <img src="{img_uri}" alt="{esc(slide['id'])}" />
  </div>
  <div class="split-right">
    <div class="content-body">
      <div class="slide-head-row">
        <div class="kicker">{esc(slide["kicker"])}</div>
        <div class="corner-brand">{lockup_html}</div>
      </div>
      <h2 class="slide-title-ja">{esc(slide["title_ja"])}</h2>
      <p class="slide-title-en">{esc(slide["title_en"])}</p>
      <p class="lead-ja">{esc(slide["lead_ja"])}</p>
      <p class="lead-en">{esc(slide["lead_en"])}</p>
      {bullets_html}
    </div>
    <div class="split-bottom">
      {info_html}
      {footer_html}
    </div>
  </div>
</section>"""

    if layout == "comparison-table":
        cols = slide["columns"]
        rows_html = []
        for row in slide["rows"]:
            c1_en = f'<div class="cmp-cell__en">{esc(row["col1_en"])}</div>' if row.get("col1_en") else ""
            c2_en = f'<div class="cmp-cell__en">{esc(row["col2_en"])}</div>' if row.get("col2_en") else ""
            rows_html.append(
                "<tr>"
                f'<td class="cmp-label"><div class="cmp-label__ja">{esc(row["label_ja"])}</div>'
                f'<div class="cmp-label__en">{esc(row["label_en"])}</div></td>'
                f'<td class="cmp-cell"><div class="cmp-cell__ja">{esc(row["col1_ja"])}</div>{c1_en}</td>'
                f'<td class="cmp-cell"><div class="cmp-cell__ja">{esc(row["col2_ja"])}</div>{c2_en}</td>'
                "</tr>"
            )
        banner = slide["banner"]
        return f"""<section class="slide slide--full">
  <div class="full-top">
    <div class="slide-head-row">
      <div class="kicker">{esc(slide["kicker"])}</div>
      <div class="corner-brand">{lockup_html}</div>
    </div>
    <h2 class="slide-title-ja">{esc(slide["title_ja"])}</h2>
    <p class="slide-title-en">{esc(slide["title_en"])}</p>
    <p class="lead-ja lead-ja--compact">{esc(slide["lead_ja"])}</p>
    <p class="lead-en lead-en--compact">{esc(slide["lead_en"])}</p>

    <table class="cmp-table">
      <thead>
        <tr>
          <th class="cmp-th-empty"></th>
          <th class="cmp-th">{esc(cols[0])}</th>
          <th class="cmp-th">{esc(cols[1])}</th>
        </tr>
      </thead>
      <tbody>
        {"".join(rows_html)}
      </tbody>
    </table>
  </div>

  <div class="full-bottom">
    <div class="banner-box">
      <div class="banner-box__ja">{esc(banner["ja"])}</div>
      <div class="banner-box__en">{esc(banner["en"])}</div>
    </div>
    {footer_html}
  </div>
</section>"""

    if layout == "text-only":
        bullets_html = render_bullets(slide.get("bullets", []))
        banner = slide["banner"]
        return f"""<section class="slide slide--full">
  <div class="full-top">
    <div class="slide-head-row">
      <div class="kicker">{esc(slide["kicker"])}</div>
      <div class="corner-brand">{lockup_html}</div>
    </div>
    <h2 class="slide-title-ja">{esc(slide["title_ja"])}</h2>
    <p class="slide-title-en">{esc(slide["title_en"])}</p>
    <p class="lead-ja">{esc(slide["lead_ja"])}</p>
    <p class="lead-en">{esc(slide["lead_en"])}</p>
    <div class="text-only-bullets">{bullets_html}</div>
  </div>

  <div class="full-bottom">
    <div class="banner-box">
      <div class="banner-box__ja">{esc(banner["ja"])}</div>
      <div class="banner-box__en">{esc(banner["en"])}</div>
    </div>
    {footer_html}
  </div>
</section>"""

    if layout == "budget-table":
        rows_html = []
        for row in slide["rows"]:
            cat_en = f'<div class="bgt-cat__en">{esc(row["cat_en"])}</div>' if row.get("cat_en") else ""
            rows_html.append(
                "<tr>"
                f'<td class="bgt-cat"><div class="bgt-cat__ja">{esc(row["cat_ja"])}</div>{cat_en}</td>'
                f'<td class="bgt-items"><div class="bgt-items__ja">{esc(row["items_ja"])}</div>'
                f'<div class="bgt-items__en">{esc(row["items_en"])}</div></td>'
                f'<td class="bgt-amount"><div class="bgt-amount__ja">{esc(row["amount_ja"])}</div>'
                f'<div class="bgt-amount__en">{esc(row["amount_en"])}</div></td>'
                "</tr>"
            )
        tot = slide["total"]
        capex_note = ""
        if tot.get("capex_ja"):
            capex_note = (
                '<div class="total-capex">'
                f'<div class="total-capex__ja">{esc(tot["capex_ja"])}</div>'
                f'<div class="total-capex__en">{esc(tot["capex_en"])}</div>'
                "</div>"
            )
        return f"""<section class="slide slide--full slide--budget">
  <div class="full-top">
    <div class="slide-head-row">
      <div class="kicker">{esc(slide["kicker"])}</div>
      <div class="corner-brand">{lockup_html}</div>
    </div>
    <h2 class="slide-title-ja">{esc(slide["title_ja"])}</h2>
    <p class="slide-title-en">{esc(slide["title_en"])}</p>
    <p class="lead-ja lead-ja--compact">{esc(slide["lead_ja"])}</p>
    <p class="lead-en lead-en--compact">{esc(slide["lead_en"])}</p>

    <table class="bgt-table">
      <tbody>
        {"".join(rows_html)}
      </tbody>
    </table>
  </div>

  <div class="full-bottom">
    <div class="total-banner">
      <div class="total-banner__label">
        <div class="total-banner__label-ja">{esc(tot["label_ja"])}</div>
        <div class="total-banner__label-en">{esc(tot["label_en"])}</div>
      </div>
      <div class="total-banner__notes">
        <div class="total-banner__note-ja">{esc(tot["note_ja"])}</div>
        <div class="total-banner__note-en">{esc(tot["note_en"])}</div>
        {capex_note}
      </div>
      <div class="total-banner__amount">
        <div class="total-banner__amount-ja">{esc(tot["amount_ja"])}</div>
        <div class="total-banner__amount-en">{esc(tot["amount_en"])}</div>
      </div>
    </div>
    {footer_html}
  </div>
</section>"""

    raise ValueError(f"Unsupported slide layout: {layout}")


def build_html(manifest: dict, base_dir: Path) -> str:
    brand = manifest["brand"]
    deck = manifest["deck"]
    width_in = deck.get("page_width_in", 16)
    height_in = deck.get("page_height_in", 9)

    fonts_dir = (base_dir / brand["fonts_dir"]).resolve()
    font_css = build_font_css(fonts_dir)
    lockup_html = build_kiji_lockup(brand, base_dir)

    categories = manifest["categories"]
    slides = manifest["slides"]
    slides_html = "\n".join(
        render_slide(slide, idx, len(slides), categories, lockup_html, base_dir)
        for idx, slide in enumerate(slides, start=1)
    )

    return f"""<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<title>{esc(deck["title"])}</title>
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

html, body {{
  width: {width_in}in;
  background: #F3F6FA;
  color: #1B2430;
  font-family: "Hanken Grotesk", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-font-smoothing: antialiased;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}}

.slide {{
  width: {width_in}in;
  height: {height_in}in;
  background: #F3F6FA;
  page-break-after: always;
  break-after: page;
  overflow: hidden;
  position: relative;
}}

.slide:last-child {{
  page-break-after: auto;
  break-after: auto;
}}

/* Brand lockup */
.kiji-lockup {{
  display: inline-flex;
  align-items: center;
  gap: 8px;
}}

.kiji-lockup__mark {{
  width: 19px;
  height: 19px;
  display: block;
  flex: 0 0 auto;
}}

.kiji-lockup__text {{
  font-family: "Hanken Grotesk", sans-serif;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.14em;
  line-height: 1;
  color: #1B2430;
}}

.corner-brand {{
  opacity: 0.78;
}}

.corner-brand .kiji-lockup__mark {{
  width: 16px;
  height: 16px;
}}

.corner-brand .kiji-lockup__text {{
  font-size: 12px;
  letter-spacing: 0.14em;
}}

/* Photo pane — exact 3:4 full-bleed column (6.75in x 9in) for zero cropping */
.photo-pane {{
  width: 6.75in;
  height: 9in;
  flex: 0 0 6.75in;
  overflow: hidden;
  background: #E2E8F0;
}}

.photo-pane img {{
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}}

/* Cover slide */
.slide--cover {{
  display: flex;
  flex-direction: row;
  background: #DCEAF7;
}}

.cover-left {{
  flex: 1 1 auto;
  width: 9.25in;
  height: 9in;
  background: #DCEAF7;
  padding: 0.56in 0.78in 0.42in 0.88in;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}}

.cover-brand {{
  flex: 0 0 auto;
}}

.cover-center {{
  display: flex;
  flex-direction: column;
  justify-content: center;
  margin-top: -0.18in;
}}

.cover-kicker-ja {{
  font-size: 19px;
  font-weight: 600;
  color: #1D63A8;
  letter-spacing: 0.04em;
  margin-bottom: 6px;
}}

.cover-kicker-en {{
  font-size: 16px;
  font-weight: 600;
  color: #1D63A8;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  margin-bottom: 34px;
}}

.cover-title-ja {{
  font-family: "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", Georgia, serif;
  font-size: 62px;
  font-weight: 700;
  line-height: 1.24;
  letter-spacing: 0.01em;
  color: #151E29;
  margin-bottom: 18px;
}}

.cover-title-en {{
  font-family: "Hiragino Mincho ProN", Georgia, "Times New Roman", serif;
  font-size: 32px;
  font-weight: 600;
  line-height: 1.25;
  color: #364554;
  margin-bottom: 34px;
}}

.cover-lead-ja {{
  font-size: 20px;
  font-weight: 400;
  line-height: 1.6;
  color: #1B2430;
  margin-bottom: 10px;
}}

.cover-lead-en {{
  font-size: 18px;
  font-weight: 400;
  line-height: 1.5;
  color: #5C6B7A;
}}

/* Split photo slide */
.slide--split {{
  display: flex;
  flex-direction: row;
  background: #F3F6FA;
}}

.split-right {{
  flex: 1 1 auto;
  width: 9.25in;
  height: 9in;
  padding: 0.62in 0.72in 0.42in 0.72in;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}}

.content-body {{
  display: flex;
  flex-direction: column;
}}

.slide-head-row {{
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}}

.kicker {{
  font-size: 17px;
  font-weight: 600;
  color: #1D63A8;
  letter-spacing: 0.1em;
}}

.slide-title-ja {{
  font-family: "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", Georgia, serif;
  font-size: 38px;
  font-weight: 700;
  line-height: 1.24;
  color: #151E29;
  margin-bottom: 4px;
}}

.slide-title-en {{
  font-family: "Hiragino Mincho ProN", Georgia, "Times New Roman", serif;
  font-size: 23px;
  font-weight: 600;
  line-height: 1.28;
  color: #566575;
  margin-bottom: 16px;
}}

.lead-ja {{
  font-size: 18.5px;
  font-weight: 400;
  line-height: 1.58;
  color: #1B2430;
  margin-bottom: 6px;
}}

.lead-en {{
  font-size: 16px;
  font-weight: 400;
  line-height: 1.48;
  color: #5C6B7A;
  margin-bottom: 22px;
}}

.lead-ja--compact {{
  margin-bottom: 4px;
}}

.lead-en--compact {{
  margin-bottom: 14px;
}}

/* Bilingual bullets with left blue bar */
.bullet-list {{
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 13px;
}}

.bilingual-bullet {{
  border-left: 3px solid #77AEDD;
  padding-left: 14px;
}}

.bilingual-bullet__ja {{
  font-size: 18.5px;
  font-weight: 400;
  line-height: 1.42;
  color: #1B2430;
  margin-bottom: 2px;
}}

.bilingual-bullet__en {{
  font-size: 15.5px;
  font-weight: 400;
  line-height: 1.38;
  color: #5C6B7A;
}}

/* Bottom info box on split slides */
.split-bottom {{
  display: flex;
  flex-direction: column;
  gap: 18px;
}}

.info-box {{
  background: #DFECF8;
  border-radius: 10px;
  padding: 16px 20px;
  display: grid;
  grid-template-columns: 1fr;
  gap: 24px;
}}

.info-box--two {{
  grid-template-columns: 1.05fr 1fr;
}}

.info-col__label {{
  font-size: 14.5px;
  font-weight: 600;
  color: #1D63A8;
  margin-bottom: 6px;
}}

.info-col__ja {{
  font-size: 16.5px;
  font-weight: 400;
  line-height: 1.45;
  color: #1B2430;
  margin-bottom: 4px;
}}

.info-col__en {{
  font-size: 14.5px;
  font-weight: 400;
  line-height: 1.4;
  color: #5C6B7A;
}}

/* Full-width slides (comparison, text-only, budget) */
.slide--full {{
  padding: 0.54in 0.92in 0.42in 0.92in;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}}

.full-top {{
  display: flex;
  flex-direction: column;
}}

.full-bottom {{
  display: flex;
  flex-direction: column;
  gap: 16px;
}}

.text-only-bullets {{
  margin-top: 6px;
}}

.text-only-bullets .bullet-list {{
  gap: 16px;
}}

/* Comparison table (Slide 03) */
.cmp-table {{
  width: 100%;
  border-collapse: collapse;
  margin-top: 2px;
}}

.cmp-th-empty {{
  width: 33%;
  border-bottom: 1.5px solid #C7D5E3;
  padding-bottom: 10px;
}}

.cmp-th {{
  width: 33.5%;
  text-align: left;
  font-size: 22px;
  font-weight: 700;
  color: #1D63A8;
  padding: 0 12px 10px 0;
  border-bottom: 1.5px solid #C7D5E3;
}}

.cmp-table td {{
  padding: 7.5px 12px 7.5px 0;
  border-bottom: 1px solid #D0DCE8;
  vertical-align: top;
}}

.cmp-label__ja {{
  font-size: 17.5px;
  font-weight: 700;
  line-height: 1.35;
  color: #1B2430;
}}

.cmp-label__en {{
  font-size: 14.5px;
  font-weight: 400;
  line-height: 1.35;
  color: #5C6B7A;
  margin-top: 2px;
}}

.cmp-cell__ja {{
  font-size: 18px;
  font-weight: 400;
  line-height: 1.35;
  color: #1B2430;
}}

.cmp-cell__en {{
  font-size: 14.5px;
  font-weight: 400;
  line-height: 1.35;
  color: #5C6B7A;
  margin-top: 2px;
}}

/* Callout banner (Slides 03 & 05) */
.banner-box {{
  background: #DFECF8;
  border-radius: 10px;
  padding: 15px 22px;
}}

.banner-box__ja {{
  font-size: 18px;
  font-weight: 700;
  line-height: 1.42;
  color: #1B2430;
  margin-bottom: 4px;
}}

.banner-box__en {{
  font-size: 15px;
  font-weight: 400;
  line-height: 1.4;
  color: #5C6B7A;
}}

/* Budget table (Slide 13) */
.slide--budget {{
  padding-top: 0.54in;
}}

.bgt-table {{
  width: 100%;
  border-collapse: collapse;
  margin-top: 4px;
}}

.bgt-table td {{
  padding: 9.5px 0;
  border-bottom: 1px solid #D0DCE8;
  vertical-align: top;
}}

.bgt-cat {{
  width: 16%;
  padding-right: 16px;
}}

.bgt-cat__ja {{
  font-size: 18px;
  font-weight: 700;
  line-height: 1.35;
  color: #1B2430;
}}

.bgt-cat__en {{
  font-size: 14.5px;
  font-weight: 400;
  line-height: 1.35;
  color: #5C6B7A;
  margin-top: 2px;
}}

.bgt-items {{
  width: 71%;
  padding-right: 20px;
}}

.bgt-items__ja {{
  font-size: 17px;
  font-weight: 400;
  line-height: 1.42;
  color: #1B2430;
}}

.bgt-items__en {{
  font-size: 14px;
  font-weight: 400;
  line-height: 1.38;
  color: #5C6B7A;
  margin-top: 3px;
}}

.bgt-amount {{
  width: 13%;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}}

.bgt-amount__ja {{
  font-size: 22px;
  font-weight: 700;
  line-height: 1.25;
  color: #1D63A8;
}}

.bgt-amount__en {{
  font-size: 14.5px;
  font-weight: 500;
  line-height: 1.35;
  color: #5C6B7A;
  margin-top: 2px;
}}

/* Total banner (Slide 13) */
.total-banner {{
  background: #DFECF8;
  border-radius: 10px;
  padding: 14px 20px;
  display: grid;
  grid-template-columns: 78px 1fr 170px;
  align-items: center;
  gap: 16px;
}}

.total-banner__label-ja {{
  font-size: 20px;
  font-weight: 700;
  color: #1B2430;
  line-height: 1.25;
}}

.total-banner__label-en {{
  font-size: 14.5px;
  font-weight: 500;
  color: #5C6B7A;
  margin-top: 2px;
}}

.total-banner__note-ja {{
  font-size: 16.5px;
  font-weight: 600;
  color: #1B2430;
  line-height: 1.38;
}}

.total-banner__note-en {{
  font-size: 14px;
  font-weight: 400;
  color: #5C6B7A;
  line-height: 1.35;
  margin-top: 2px;
}}

.total-capex {{
  margin-top: 7px;
  padding-top: 7px;
  border-top: 1px solid #C2D7EC;
}}

.total-capex__ja {{
  font-size: 14px;
  font-weight: 600;
  color: #1D63A8;
  line-height: 1.35;
}}

.total-capex__en {{
  font-size: 12.5px;
  font-weight: 400;
  color: #46627D;
  line-height: 1.35;
  margin-top: 1px;
}}

.total-banner__amount {{
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}}

.total-banner__amount-ja {{
  font-size: 27px;
  font-weight: 700;
  color: #1D63A8;
  line-height: 1.2;
}}

.total-banner__amount-en {{
  font-size: 15px;
  font-weight: 500;
  color: #5C6B7A;
  margin-top: 3px;
}}

/* Bottom category navigation bar + page number */
.slide-footer {{
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  flex: 0 0 auto;
}}

.nav-strip {{
  display: flex;
  align-items: flex-start;
  gap: 22px;
}}

.nav-item {{
  display: flex;
  flex-direction: column;
}}

.nav-item__bar {{
  display: block;
  height: 2.5px;
  width: 100%;
  min-width: 36px;
  background: #C7D5E3;
  margin-bottom: 6px;
}}

.nav-item--active .nav-item__bar {{
  background: #1D63A8;
}}

.nav-item__ja {{
  font-size: 14.5px;
  font-weight: 600;
  color: #7A8B9C;
  line-height: 1.3;
  white-space: nowrap;
}}

.nav-item--active .nav-item__ja {{
  color: #1D63A8;
}}

.nav-item__en {{
  font-size: 13px;
  font-weight: 400;
  color: #8A9AAC;
  line-height: 1.3;
  white-space: nowrap;
}}

.nav-item--active .nav-item__en {{
  color: #1D63A8;
}}

.page-counter {{
  font-size: 15px;
  font-weight: 500;
  color: #6B7C8E;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  padding-top: 4px;
}}
</style>
</head>
<body>
{slides_html}
</body>
</html>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the Kiji Bakery Cafe Appliances PDF deck.")
    parser.add_argument(
        "manifest",
        nargs="?",
        default=str(Path(__file__).resolve().parent / "appliances_manifest.json"),
        help="Path to appliances_manifest.json",
    )
    parser.add_argument(
        "--output",
        default=None,
        help="Optional output PDF path (defaults to deck.output_pdf beside manifest)",
    )
    args = parser.parse_args()

    manifest_path = Path(args.manifest).resolve()
    base_dir = manifest_path.parent
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    output_pdf = (
        Path(args.output).resolve()
        if args.output
        else (base_dir / manifest["deck"]["output_pdf"]).resolve()
    )
    output_pdf.parent.mkdir(parents=True, exist_ok=True)

    html_doc = build_html(manifest, base_dir)
    chrome = find_chrome()

    with tempfile.TemporaryDirectory(prefix="kiji-appliances-") as tmpdir:
        html_path = Path(tmpdir) / "deck.html"
        html_path.write_text(html_doc, encoding="utf-8")

        cmd = [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--print-to-pdf-no-header",
            f"--print-to-pdf={output_pdf}",
            html_path.as_uri(),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    print(f"Wrote {output_pdf} ({output_pdf.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
