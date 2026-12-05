# Plan 103 — Menus in several languages

Status: phases 1, 2 and 3 are live. Phases 1 and 2 went live on 5 December
2026 at about 03:10 UTC (release of `dev` `b21bc155b`), and phase 3 and the
order page at 07:04 UTC (release of `dev` `f1bd0a55f`). Phase 3 has English
and Japanese only (the owner's choice, 5 December 2026).

## Goal

A café writes its menu one time and shows it in each language that its
guests read. A guest on the QR order page sees the item names, the
descriptions and the sections in the guest's language. Each screen in the shop
shows its menu in one language, or in two languages, one line under the other.
Sous Chef translates the menu, and a person checks the result.

Plan 101 translated the Portal and the order page's own buttons and labels.
It did not translate the shop's content: the menu title, the sections, the
item names, the descriptions and the text on a board. This plan owns that
content. It replaces "the menu boards in the shop's language" of Plan 101
phase 8.

## Facts (origin/dev `8c46b63b7`, 4 December 2026)

- `@kiji-kinetics/std/language` has the languages of the Portal and the shop
  pages: `LANGUAGES = ["en", "ja"]`. `defineMessages` takes exactly an `en`
  and a `ja` object. A third Portal language needs about 9,200 more strings.
- The menu draft (`@kiji-kinetics/menu-draft-crdt`, Yjs) holds one text for
  each field: the menu `title`, each section `title`, and each item
  `displayName` and `description`.
- A board (`@kiji-kinetics/menu-board-crdt`, Yjs, state limit 256 KiB) holds
  one text for each text prop. `MENU_BOARD_TEXT_PROPS` lists them: `heading`
  (`eyebrow`, `title`, `detail`), `section` (`note`), `featured` (`label`,
  `note`), `order_qr` (`title`, `detail`), `pickup_codes` (`title`), `text`
  (`text`) and `image` (`altText`). Each prop is one key of the element.
- A board release copies the draft's section titles and item names
  (`MenuBoardReleaseSection`, `MenuBoardReleaseItem`). A TV at `/tv` reads the
  release and the live facts from `GET /v1/screens/feed`. A screen row has a
  `name` and a `boardId`, and no language.
- The publication (`areas/cafe/contract/server/menu-publication.ts`) sends the
  menu name and the section names to Commerce. It does not send the item
  names. A Commerce menu entry (`CommerceBuyerMenuEntryV1`) has no name.
- The order page shows a shop item by its product listing:
  `listing.title` and `listing.description`. The board shows the draft's
  `displayName`. So a person who renames an item in **Menu items** changes
  the board and not the order page.
- The order page has an English / 日本語 choice that the browser keeps. When a
  checkout session loads, `applySessionPresentation` sets the language from
  the checkout profile's `locale`. This replaces the guest's own choice.
- Modifier groups and their options have one `name` each in Commerce. No
  Portal page edits them; the Register reads them.
- The board's body font has the fallback `"Noto Sans JP"`. The display fonts
  (`Fraunces`, the condensed price font) have no Japanese fallback, so a TV
  draws a Japanese title in the device's default font.
- The Commerce spec (`services/commerce/docs/spec.md`) has no language,
  locale or translation rule.

## Decisions

### D1 — Menu languages are separate from the Portal languages

A new type `MenuLanguage` in `@kiji-kinetics/std/language` lists the
languages that a menu can have. It starts with `en` and `ja`, the languages
that the order page's buttons have. A later phase adds a language to this list
with the order page's 101 interface strings for it (`cafe-copy.ts` and
`order-ahead.tsx`), not with the 9,200 Portal strings. The Portal languages
stay `en` and `ja`.

A guest can choose a language only when the menu has it and the order page
has its interface text.

### D2 — One source language and at most three translations

Each café menu has one source language and zero to three translation
languages. The source is the language in which people write the menu. The
draft's root map keeps `sourceLanguage` and `languages`. A menu has no source
language until a person names it in the **Menu items** sheet; until then it
works as before this plan.

The source text is complete: every field has it. A translation can be
missing. A person who can edit the menu changes the list. A change of the
source language loses no text: a translation in the new source language
becomes the source text, and the old source text becomes the translation in
the old language. A removed language loses its translations, after a check
in place.

The limit of four languages keeps the largest possible board under its state
limit: 48 elements × 3 text props × 280 characters × 3 bytes is about 121 KB
for each language of Japanese text. A real board has much less text.

### D3 — Where each text lives

| Text                                       | Edited in                                          | Read by                                 |
| ------------------------------------------ | -------------------------------------------------- | --------------------------------------- |
| Menu title, section titles                 | Menu draft                                         | Commerce menu, boards, order page       |
| Item name and description                  | Menu draft                                         | Commerce menu entry, boards, order page |
| Board text (headings, notes, QR, alt text) | Board                                              | Board release, TV                       |
| Modifier group and option names            | Commerce modifier group, when it is made (phase 3) | Order page, Register                    |
| Product listing title and description      | Not in this plan                                   | Online shop pages                       |

Each text has one place. A translation lives beside its source text in the
same document or record.

### D4 — One item name on the board and on the order page

The publication sends each item's `displayName` and `description` to its
Commerce menu entry, with their translations. The buyer menu entry gets a
`name` and a `description`. The order page shows the entry's name, and the
product listing's title only for a menu that a person published before this
change. This fixes the gap in the facts: a renamed item then changes on the
board and on the order page together.

### D5 — The stored shape of a translation

A translation is a sibling key of its source prop: `title@ja` beside `title`,
`displayName@en` beside `displayName`. Its value is one record, with the same
text limit as its source:

- the text,
- the SHA-256 digest of the source text that it translated, and
- who wrote it: a person or an agent.

A write replaces the whole record, so the text and its digest always agree.
Old documents stay valid, because a document with no translation key is a
document in its source language. No migration is necessary. The validators
accept a translation key of any menu language, because two people can change
the languages and a translation at the same time; a read shows only the
menu's languages.

### D6 — A missing or outdated translation shows the source text

A translation is outdated when its source digest is not the digest of the
current source text. A guest then sees the source text for that field, and
not the old translation. A description can name an ingredient or an allergen,
so an old translation can be wrong in a way that matters.

The editor marks each missing and each outdated translation. A publication
does not stop for them. Its confirmation says how many fields show the source
text, for each language.

### D7 — How the guest's language is chosen

The order page chooses its first language in this order:

1. the guest's saved choice in this browser;
2. the first of the browser's `navigator.languages` that the menu has;
3. the menu's source language.

The checkout profile's `locale` stops replacing the guest's saved choice; it
only sets the page language when the menu has no languages list (a shop page
that is not a café). The language dropdown lists the menu's languages, each
by its own name.

The order page shows each cart line and each order line by its menu entry in
the guest's language. The order record does not change: each line keeps the
variant title, as today, so the staff, the kitchen screen and the reports
read one name.

### D8 — Each screen chooses one or two languages

A screen row gets `languages`: one or two menu languages, the source language
by default. The **Screens** sheet sets it, next to the board.

- With one language, the TV shows every text in that language.
- With two languages, item names and section titles show the second language
  as a smaller line under the first. Headings, notes and free text show the
  first language only. A person who wants the second language there adds a
  second text element.

The same board then plays on a Japanese screen and on an English screen. The
canvas editor has a language switch, so a person can see and edit the board
in each language and see the two-line view. A release keeps every language,
and the TV chooses.

The TV sets the `lang` attribute of each text to its language, so that the
browser draws Japanese glyphs and not Chinese ones. The display fonts get a
Japanese fallback, as the body font has.

### D9 — The buyer read takes a language

The Shopify reference is the Storefront API's `@inContext(language:)`: the
caller names a language, and the answer has the text in that language, with
the shop's primary language as the fallback.

Pantry differs from Shopify here: one buyer catalog carries every language of
a menu, and the order page chooses. Commerce serves the catalog from a cached
snapshot, so one snapshot then serves every buyer, and a language change on
the order page reads nothing. Each menu has `sourceLanguage`, `languages` and
`translations`; each section and entry has its `translations`, and each entry
its own `name` and `description` (D4). `localizeBuyerMenu` in
`@kiji-kinetics/commerce-client` gives a menu in one language.

The publication sends only the translations of the current source text, so
D6 holds before Commerce stores a menu. The Commerce spec lists the new
fields and the fallback rule (§21).

### D10 — Sous Chef translates, and a person checks

The agent gets the same edits as a person, through the person's own checks
(Plan 81):

- `menu_board_read` and `menu_draft_read` return each text with its
  translations and their state: current, outdated or missing.
- `menu_translation_write` writes many translations in one call: the target
  (a draft field or a board prop), the language and the text. One call is one
  permission prompt. It writes only translations; it never changes a source
  text, and it never publishes.

The editor marks a translation that an agent wrote as "Translated by Sous
Chef" until a person edits it or checks it. A person who cannot edit the
menu or the board stays refused, and so does the agent in that person's chat.

### D11 — Prices, numbers and times stay as they are

A board and the order page show prices with `formatMoneyMinorEnglish` today,
for example "¥650". This reads the same in Japanese and in English. No price
or number changes with the menu language.

## Phases

| Phase | What a guest or a person can do after it                                                                                                                                                                            | Main code                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | An owner sets the menu languages. People and Sous Chef translate the menu items and sections in **Menu items**. A guest reads the QR order page in English or Japanese, with the same names as the board.           | `packages/menu-draft-crdt`, `areas/cafe/contract/server/menu-publication.ts`, `services/commerce` (food service, buyer catalog, spec), `packages/commerce-client`, `apps/storefront` |
| 2     | People and Sous Chef translate the board text on the canvas. Each screen shows one or two languages.                                                                                                                | `packages/menu-board-crdt`, `packages/cafe-control-api`, `areas/cafe/ui/features/menu-boards`, `surfaces/portal/ui/tv`                                                               |
| 3     | Modifier group and option names have translations. A guest reads them in the guest's language; the kitchen screen and the Register show the source names. More languages wait for a new decision (open decision 2). | `services/commerce` (modifier groups, spec §21), `packages/commerce-client` (`localizeBuyerMenu`), `apps/storefront/src/storefront-basket.tsx`                                       |

Phase 1 includes the fix of D7 (a saved choice is no longer replaced) and the
fix of D4 (one item name).

## Proof

One E2E journey for each phase, on a medium to hard case. Each journey saves
screenshots and a JSON file of the names that the guest and the screen show.

- Phase 1: an owner makes a Japanese menu and adds English. Sous Chef
  translates four items in one call. A guest with an English browser opens the
  QR order page and sees the English names, then switches to 日本語. A person
  changes one Japanese item name; the English guest then sees the new Japanese
  name for that item, and the editor marks one outdated translation. A staff
  member without the menu right asks Sous Chef to translate and is refused.
  The order queue shows the source names of the English guest's order.
- Phase 2: one board plays on two paired screens, one in 日本語 + English and
  one in English. Both show the translated sections; the two-line screen shows
  both names of each item. A board with a missing translation shows the
  source text on the English screen.
- Phase 3: a menu in Japanese with English has a modifier group in Japanese
  with English names. An English guest reads "Oat milk" and the Japanese
  name of an option that nobody translated, orders a latte with oat milk, and
  the kitchen screen shows オーツミルク. Commerce refuses an option with two
  English names. (`cafe-modifier-languages.test.ts`)

## Cost of each tenant

The plan adds no cron trigger, no alarm, no poll and no queue message. A
translation is a write to a document that the café already edits. A
publication writes the same Commerce rows as today, with more text in them. A
language change on the order page is a read. An idle Organisation costs the
same as today.

## Known limits

- The product listing (the online shop's product page) keeps one language.
  The listing and the description drafting of the Products page are separate
  work.
- An allergen is free text in a description. A machine translation of it can
  be wrong. Structured allergens are separate work.
- The kitchen screen, the Register and the receipts show the variant title in
  the source language. This title can differ from the menu name of D4; that
  gap exists today and stays. They show the option names in the source
  language too.
- Option groups (Commerce modifier groups) get their translations in the
  Items sheet of the Menu page and from Sous Chef since Plan 108 phase 2. A
  publication writes a new group revision with the current translations.
- Nobody reviews the translations of Sous Chef, except the person who checks
  them in the editor.

## Open decisions

1. A guest sees the source text for an outdated translation (D6).
   Recommendation: yes, because an old description can name a wrong
   ingredient. Cost: a guest can see two languages on one page for some time.
   Default: the source text.
2. More guest languages. Decided for phase 3: English and Japanese only (the
   owner, 5 December 2026). Traditional Chinese, Simplified Chinese and Korean
   need a new decision. Cost: 101 interface strings for each language, written
   by an agent, and the menu translations of each shop.
3. A badge "Translated by Sous Chef" on the guest's page. Recommendation: no;
   the mark stays in the editor. Default: no badge.
