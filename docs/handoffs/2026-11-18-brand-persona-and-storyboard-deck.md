# Handoff: Purin brand persona, product story, and 12-slide storyboard deck

Date: 2026-11-30 (initial cut 2026-11-18; updated in `~/Dev/purin-labs/pantry`)
Repository: `/Users/pta/Dev/purin-labs/pantry`
Related docs: [Plan 65 — Hairline SVGs](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/plan-65-hairline-svgs.md), [Plan 91 — Seams Atelier Rename](../history/plan-91-seams-atelier-rename.md), [Voice Handover](../plan-82-voice-handover.md), [Plan 24 — Bakery Automation](../plan-24-cafeos-bakery-automation.md)

## 1. Completed Deliverables (Saved in Repository Folder)

All brand persona guides, `16:9` storyboard manifests, bilingual previews, and the reproducible `16in × 9in` PDF generator live in `docs/brand/storyboard-deck/`:

| File | Description |
| --- | --- |
| [`docs/brand/storyboard-deck/story-and-persona.md`](../brand/storyboard-deck/story-and-persona.md) | Purin brand persona & voice (Cat + Custard Pudding symbol, official palette, EN/JA tone, anti-positioning), target segment (small bakeries and small cafés, `~$20/month` + usage, two revenue streams), product structure & Seams pivot (Pantry now, Gantry later), `Mika` & `Ken` personas, pain-point matrix, and the 6-slide web pitch (`01`, `03`, `04`, `08`, `09`, `11`) |
| [`docs/brand/storyboard-deck/pdf_manifest.json`](../brand/storyboard-deck/pdf_manifest.json) | 12-slide English **Purin Storyboard** manifest (`Purin Pantry`, `Sous Chef`, `Purin Checkout`, `Purin Gantry`, `Purin Mitten`, `Artisan Eyes`, `purin.io`, canonical `../purin-logo/purin-wordmark.svg`); the cover and tagline match the `purin.io` hero |
| [`docs/brand/storyboard-deck/pdf_manifest.ja.json`](../brand/storyboard-deck/pdf_manifest.ja.json) | 12-slide Japanese **Purin ストーリーボード** manifest (refined natural Tokyo founder Japanese; product names stay in English; **no native review yet**) |
| [`docs/brand/storyboard-deck/storyboard-slideshow.md`](../brand/storyboard-deck/storyboard-slideshow.md) & [`storyboard-slideshow.ja.md`](../brand/storyboard-deck/storyboard-slideshow.ja.md) | Bilingual 12-slide Markdown previews synchronized with both manifests |
| [`docs/brand/storyboard-deck/build_pdf_deck.py`](../brand/storyboard-deck/build_pdf_deck.py) | Reproducible Headless Chrome `--print-to-pdf` generator harmonized with the Purin logo palette (`#301D17` Cat, `#F0B141` Custard, `#B54D1F` Caramel, `#FBF0DC` Cream) and supporting `cover`, `split`, `modules` (Slide 03, no artwork), `close`, and `economics` layouts. Page, page-label, and figure numbers come from slide order (`deck.page_label_format`, `deck.caption_format`) |
| `docs/brand/storyboard-deck/images/slide-01-cover.jpg` … `slide-11-flagship-studio.jpg` | 11 widescreen (`16:9`) pastel 2D indie-anime `Mika` illustrations (thin charcoal pencil-ink linework, soft lavender cel shadows, zero embedded brand text). File names keep their original numbers; Slide 03 has no artwork, so slides 04–12 use images `03`–`11` |
| `docs/brand/storyboard-deck/references/ref-01-*.jpg` … `ref-11-*.jpg` | 11 style reference images locking the pastel linework, character, and lavender-shadow art direction |

**Storage note (`Plan 92`):** Binary files (`.jpg`, `.pdf`) go to R2 via `node scripts/repo-binaries.mjs upload` rather than directly into Git. Text, JSON, and script files commit normally to Git.

### Why the 11 Illustrations Stay Brand-Agnostic

None of the 11 hand-drawn image files contain `Purin`, `Seams`, or `Satyr` text inside the artwork — only universal kitchen labels (`4:00`, `48h`, `25g`, `BUTTER`, `FLOUR`, `SOLD OUT`, `MENU`, `CLOSED`, `6:00`). All brand names and the official SVG wordmark live in `pdf_manifest*.json` and `build_pdf_deck.py`.

---

## 2. Remaining Tasks for `/Users/pta/Dev/purin-labs/pantry`

### Owner Pain-Point Ratings & Orchestration Thesis (2026-11-19)

Beyond the core three pain points (`04:00 AM` starts, long prep, dish work), the owner ranked five additional bakery pain points:

- **8/10 — Freshness waste vs. midday sell-outs** (lead with `Purin Checkout` live stock + on-demand cold-cassette oven bakes; now included in the 6-slide web cut as Slide 08)
- **7/10 — Gift-pack tedium and founder lock-in** (lead with versioned `Kitchen`/`Brain` workflows, `Artisan Eyes` crust target, and compact gift-pack seal/label cell)
- **6/10 — Split-second timer anxiety** (`Kitchen` timeline + shop voice + closed-loop oven vision/unload)
- **3/10 — Heat, burns, and radiant fatigue** (keep secondary)
- **3/10 — Repetitive strain and heavy loads** (keep secondary)

Core robotics thesis: standalone bakery robots stall as cute `20/100` demos; **cross-system orchestration** across live commerce, cold-hold FIFO lots, oven changeovers, and human approvals carries bakery robotics past the `80/100` finish line. Every physical move passes MuJoCo simulation before hardware purchase.

**2026-11-30 pitch alignment (advisor call):** Robotics orchestration and simulation come later, inside **Purin Gantry** (smart kitchen sensors and appliance reports first, then cobot workflows). **Purin Pantry** is the product today (kitchen automation and café operations management). **Sous Chef** is the Seams agent infrastructure applied to bakery and café operations; **Purin Checkout** uses the open-source Seams Wallet SDK to connect Square, KOMOJU, or GMO. The target is small bakery and small café owners at a competitive `~$20/month` plus usage. The Gantry slide (Slide 10) is outside the 6-slide web cut.

### Task 1 — Upload the Updated Binaries to R2 and Commit

The Slide 09 v4 and Slide 11 Flagship #1 images are already copied into `images/`, and both 12-page PDFs are built. Run this command from `/Users/pta/Dev/purin-labs/pantry` to rebuild both PDFs, sync updated binaries to R2 (`Plan 92`), and commit explicit paths:

```bash
cd /Users/pta/Dev/purin-labs/pantry && \
python3 docs/brand/storyboard-deck/build_pdf_deck.py && \
python3 docs/brand/storyboard-deck/build_pdf_deck.py docs/brand/storyboard-deck/pdf_manifest.ja.json && \
node scripts/repo-binaries.mjs upload \
  docs/brand/storyboard-deck/images \
  docs/brand/storyboard-deck/purin_storyboard.pdf \
  docs/brand/storyboard-deck/purin_storyboard_ja.pdf && \
git add \
  docs/brand/storyboard-deck/story-and-persona.md \
  docs/brand/storyboard-deck/pdf_manifest.json \
  docs/brand/storyboard-deck/pdf_manifest.ja.json \
  docs/brand/storyboard-deck/storyboard-slideshow.md \
  docs/brand/storyboard-deck/storyboard-slideshow.ja.md \
  docs/brand/storyboard-deck/build_pdf_deck.py \
  docs/handoffs/2026-11-18-brand-persona-and-storyboard-deck.md \
  repo-binaries.json \
  .gitignore && \
git commit -m "Align Purin 12-slide EN/JA storyboard decks with the Bakery OS pitch" && \
git push
```

This builds `docs/brand/storyboard-deck/purin_storyboard.pdf` (English, 12 pages) and `docs/brand/storyboard-deck/purin_storyboard_ja.pdf` (Japanese, 12 pages, no native review yet).

*(Keep `.art-card` free of CSS `box-shadow` blur so Chromium's Skia PDF exporter never emits grey bounding rectangles in macOS `PDFKit`.)*

### Task 2 — Build the Public Story Page from the 6-Slide Pitch Cut (Optional)

When ready to publish this story on the web (`apps/portal/src/features/ecommerce/page.tsx` or the standalone site repo):

1. Use the updated 6-slide web pitch cut: Slide 01 (`slide-01-cover`), Slide 03 One System (module cards, no artwork), Slide 04 (`slide-03-no-4am`), Slide 08 (`slide-07-sous-chef`), Slide 09 (`slide-08-pantry-counter`), and Slide 11 (`slide-10-six-pm-close`).
2. Optimize the selected `.jpg` illustrations to `.webp` and store binary assets above repository thresholds in R2 via `node scripts/repo-binaries.mjs upload` (`Plan 92`).

### Task 3 — Train the New Wake-Phrase ONNX Model Before Changing Voice UI Text (`Plan 82`)

Tracked with voice work in [`docs/plan-82-voice-handover.md`](../plan-82-voice-handover.md) (step 5) and `docs/handoffs/2026-11-18-voice.md`.

1. Wait until the hackathon ends and the final wake phrase (`"Hey Sous Chef"` or `"Hey Purin"`) is chosen.
2. Train and benchmark the replacement openWakeWord ONNX classifier using `scripts/plan-82-g04/wake.py` and the dataset in `~/.satyr-voice-test/wake/` (`phrase-bench.py` against G0.4 limits), and add the phrase to `services/shop-voice/shop_voice/speech.py`.
3. Only after false-wake and recall checks pass, switch the model file and spoken prompt strings in `apps/portal/src/features/voice/{control.tsx,session.ts,approvals.tsx}` and `services/platform/src/voice/vocabulary.ts` in one release.
