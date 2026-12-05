# Kiji Kinetics — Brand & Storyboard Decks

Single folder for Kiji Kinetics brand strategy, logo mark, and bilingual storyboard PDF decks.

The pivot plan is not in this folder. Its source of truth is the [Pivot Plan Google Doc](https://docs.google.com/document/d/1u72uwQg70SCWfLg8G8G2es_9OAUPUIRRh8iQUGk33es/edit?tab=t.0).

## Files

| File                                                                                                              | Purpose                                                                                                               | Tracked in git?   |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------- |
| [`story-and-persona.md`](story-and-persona.md)                                                                    | Brand persona, vision/mission, customer personas, and 6-slide/15-slide framework                                      | Yes               |
| [`kiji-mark.svg`](kiji-mark.svg)                                                                                  | Kiji double-`K` geometric SVG mark (`04`)                                                                             | Yes               |
| [`pdf_manifest.json`](pdf_manifest.json) / [`pdf_manifest.ja.json`](pdf_manifest.ja.json)                         | 15-slide storyboard deck manifests (English & Japanese)                                                               | Yes               |
| [`storyboard-slideshow.md`](storyboard-slideshow.md) / [`storyboard-slideshow.ja.md`](storyboard-slideshow.ja.md) | Markdown previews matching both manifests                                                                             | Yes               |
| [`build_pdf_deck.py`](build_pdf_deck.py)                                                                          | Headless Chrome `16in × 9in` PDF generator for both decks                                                             | Yes               |
| [`appliances_manifest.json`](appliances_manifest.json)                                                            | 13-slide bilingual (`JA + EN`) bakery cafe appliances & CapEx manifest                                                | Yes               |
| [`build_appliances_deck.py`](build_appliances_deck.py)                                                            | Headless Chrome `16in × 9in` PDF generator for the appliances deck                                                    | Yes               |
| `kiji_storyboard.pdf` / `kiji_storyboard_ja.pdf`                                                                  | Built 15-page English & Japanese storyboard PDF decks                                                                 | No (`.gitignore`) |
| `kiji_appliances.pdf`                                                                                             | Built 13-page bilingual bakery cafe appliances PDF deck                                                               | No (`.gitignore`) |
| [`screenshots/`](screenshots/)                                                                                    | Kiji Pantry screenshots from the pitch deck (demo data), English and Japanese (`.ja.png`), for the kiji.sh front page | Yes               |
| `images/`, `references/`, `appliances-images/`                                                                    | 11 pastel illustrations, style references, and 9 cafe appliance photos                                                | No (`.gitignore`) |

## Rebuild commands

```bash
# Rebuild English + Japanese 15-page storyboard PDFs
python3 docs/brand/kiji/build_pdf_deck.py
python3 docs/brand/kiji/build_pdf_deck.py docs/brand/kiji/pdf_manifest.ja.json

# Rebuild 13-page bilingual bakery cafe appliances PDF
python3 docs/brand/kiji/build_appliances_deck.py
```
