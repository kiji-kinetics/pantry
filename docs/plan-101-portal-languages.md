# Plan 101 — Portal languages

Status: phase 1 is live since 2 December 2026 (dev `edeaa911a`, Worker `pantry`
version `7fd2b6e7`). Sweep 2 (3 December 2026) translated the page bodies of
phases 2 to 8 and the demo's example data; it is live since 3 December 2026
(dev `1be4d29cb`, Worker `pantry` version `000adaf2`). Open: the agent's
language (D8), the server's text and the `lint:portal-text` ratchet.

No native speaker reviewed the Japanese text. The owner is not a native speaker,
and nobody reviews it before a release. Each phase writes natural shop Japanese
with the terms of the glossary below. A native review is open work (see "Open
decisions").

## Goal

The owner asked for languages in the Portal, "Japanese language first", with
the choice in the settings menu. The company targets a café in Japan (2027)
and APAC customers, so the people who operate a shop need Japanese. English
stays the source language. Japanese is the first language after it.

A person chooses the language in the account menu, at the foot of the sidebar:
English and 日本語, each name in its own script. The choice belongs to the
person and follows them to each browser.

## Facts (origin/dev `aff1e906a`, 2 December 2026)

- The Portal had no i18n library and no message catalogue. The UI code is
  about 730 TS/TSX files and 267,000 lines in `surfaces/portal/ui`,
  `foundation/ui` and `areas/*/ui`. The Kitchen area alone has 275 files.
- The shop pages (`apps/storefront`) already had an en/ja choice for the café
  page: `CafeLanguage`, `languageFromLocale`, `parseCafeLanguage` and complete
  `Record<CafeLanguage, …>` catalogues. The buyer has no account, so the
  choice stays in the browser (`pantry.storefront.cafe.language`).
- The Portal's preferences are server documents, one for each person and area
  (`user_preferences` in global D1, `GET`/`PATCH /v1/control/user/preferences/:area`),
  with a browser copy for the first paint (`pantry:preferences:<userId>:<area>`).
  The areas were `appearance`, `chat` and `kitchen`. The table has no check on
  the area, so a new area needs no D1 patch.
- The demo (`/demo`) answered each preference read with the defaults and kept
  no edit, so a theme or a language choice was lost on each reload.

## Decisions

### D1 — One mechanism for the Portal and the shop pages

`packages/std/src/language.ts` (`@kiji-kinetics/std/language`) holds the
parts that both need: `Language` (`"en" | "ja"`), `LANGUAGES`,
`DEFAULT_LANGUAGE`, `LANGUAGE_NAMES` (each name in its own script),
`isLanguage`, `languageFromLocale`, `intlLocale` and `defineMessages`. The shop
pages use it in place of `CafeLanguage`, `parseCafeLanguage`, their own
`languageFromLocale` and the two hand-written `<option>` names.

`std` is the module, because the commerce side (the shop pages) may import no
Platform package, and both sides already import `std`. The React parts stay in
the Portal (`foundation/ui/language.tsx`). The shop pages are a class
component with their own copy objects, and they need no context.

Only the place of the choice differs: an account preference in the Portal, the
browser in the shop pages. A buyer has no account, so this difference stays.

### D2 — The message format: typed objects, no library

A catalogue is one TypeScript object for each language:

```ts
const MESSAGES = defineMessages({
  en: {
    signOut: "Sign out",
    requestsWaiting: (count: number) =>
      `${count} permission ${count === 1 ? "request" : "requests"} waiting`,
  },
  ja: {
    signOut: "ログアウト",
    requestsWaiting: (count) => `権限リクエスト${count}件が承認待ち`,
  },
});
const messages = useMessages(MESSAGES); // in a component
```

- English is the source. `defineMessages` gives the Japanese object the type
  of the English one (`NoInfer`), so a missing key, an extra key or a wrong
  value stops the type check. These are the typed keys.
- A value with a number or a name is a function. The English function makes
  the plural; Japanese has no plural forms. The parameters are typed.
- A catalogue stays beside its component. Text that several files of one
  feature share goes into one `<feature>-messages.ts`.
- No ICU strings and no library (i18next, FormatJS, Lingui). Typed functions
  check more than a string format does, cost no bytes and no runtime, and the
  shop pages already used the same form.

The page names are the one exception to "beside its component". The routes,
the agent's screen context and the public docs read the English names in
`foundation/ui/route.ts`. `foundation/ui/page-names.ts` gives the Japanese for
each `PortalPage`, sidebar entry (`NavigationEntryId`) and sidebar group
(`NavigationSectionId`), typed by those keys. A new page without Japanese
stops the build.

### D3 — The English fallback

- A catalogue is complete in both languages. A key cannot fall back to
  English inside a translated page, because the type check refuses a missing
  key.
- A page that has no catalogue yet shows English. This is the fallback while
  the phases run.
- Data stays as it is: product, recipe and supplier names, people's names,
  server error messages, an agent's answer. The server sends no translated
  text in phase 1.
- Outside a person's scope (the sign-in page, the load of the account) the
  Portal uses the device's last language, else English.
- An unknown stored value parses as invalid and gives the default, English.

### D4 — The `lang` attribute

- `LanguageScope` sets `<html lang>` to the person's language. The screen
  reader reads Japanese with a Japanese voice, the browser picks Japanese
  glyphs, and `:lang(ja)` CSS applies.
- Each language name in the choice carries its own `lang`
  (`<label lang="ja">日本語</label>`), so a screen reader reads "日本語"
  correctly on an English page.
- The startup script of `apps/portal/index.html` sets `lang="ja"` before the
  first paint from the device key `pantry:portal-language`.

### D5 — `Intl` for dates, numbers and yen

- `intlLocale(language)` gives `ja-JP` for Japanese. For English it keeps the
  device locale when that is an English one (`en-AU`), else `en`. Before,
  each formatter used the device locale, so English text could get Japanese
  dates on a Japanese device.
- `foundation/ui/language-state.ts` holds the current language for code
  outside a component: `portalLanguage()` and `portalLocale()`. The scope sets
  it before its pages render.
- `foundation/ui/formatting.ts` follows the language: dates, money
  (`¥61,800` with `ja-JP`), compact money, relative times (`5分前`), and the
  lifecycle labels. Yen has no minor unit; `Intl` gives the digits.
- `formatMoneyMinorEnglish` stays English: menu boards and refund cards that
  customers read keep their own language. A later phase gives the boards a
  language of their own (the shop's, not the person's).

### D6 — The Japanese font fallback

`packages/frontend-theme.css` redefines `--pantry-font-sans` and
`--pantry-font-display` under `:root:lang(ja)`: Inter first (Latin letters and
figures), then Hiragino Sans, Hiragino Kaku Gothic ProN, Noto Sans JP, Yu
Gothic UI, Yu Gothic and Meiryo. Without a named Japanese font, a browser can
take a Chinese font for the kanji. The Portal loads no web font for Japanese:
each target device (Mac, iPad, Windows, Android) has one of these. Japanese
headings get `word-break: auto-phrase`, so a line breaks between phrases.

### D7 — How the preference persists

- A new preference area `language` with the values `{ language: "en" | "ja" }`
  and the command `set_language` (`packages/control-api/src/user-preferences.ts`).
  The default is English. It uses the same owner, routes, table, conflict rule
  and failure toast as the other areas.
- `UserPreferenceOwner.start()` loads `language` with `appearance`: both paint
  the first screen. `UserPreferencesProvider` gives the language to
  `LanguageScope`, so each place that mounts the provider gets the language.
- The browser keeps the document under `pantry:preferences:<userId>:language`,
  as for the other areas, and the scope writes the device hint
  `pantry:portal-language`. The hint only stops a flash of English while the
  account loads. The account decides.
- The demo applies each preference edit as Pantry does and keeps the documents
  under `pantry:demo:preferences:<area>`. A theme or a language now stays
  after a reload. The shop itself still starts again.

Cost of an idle tenant: no cron, no poll, no queue. The first read of the area
writes one row for each person, one time (`INSERT OR IGNORE`, as for the
other areas). Each Portal start reads one more document; a read is not a
write. A choice that changes no value writes nothing.

### D8 — The agent's part

- Sous Chef already answers in the language of the message: the models do
  this. A person who writes Japanese gets Japanese.
- The preference matters for text that the agent starts: an approval card, a
  scheduled summary, a Slack post, the chat's first message. Phase 2 gives the
  agent the person's language: the Portal chat turn reads the `language`
  document of the person (one D1 read, no write) and adds one line to the
  turn's instructions. Slack uses the Pantry person that the Slack account
  links to.
- The agent gets no tool to change the Portal language in phase 1. The
  language is a display preference, as the appearance is, and the agent has
  no tool for the appearance either. A tool needs a capability, a policy
  backfill and a chat journey. See "Open decisions".

### D9 — Names and style

- Product and brand names stay: Kiji Pantry, Pantry, Sous Chef, Kiji
  Checkout, Kiji Vault, Kiji Gantry, Seams Pay, and the names Jev, Brain,
  Vault, Slack, Gmail, Square, Shopify, Codex. The sidebar groups "Pantry"
  and "Gantry" stay as they are.
- The theme names (Paper, Slate, Espresso) stay as names.
- Sentences and descriptions use です/ます. Buttons and labels are short
  nouns or verbs. Counts use 件 (items) and 個 (pieces).

Glossary (phase 1):

| English            | Japanese       | English         | Japanese     |
| ------------------ | -------------- | --------------- | ------------ |
| Today              | 今日           | Orders          | 注文         |
| Register           | レジ           | Bakes           | 焼成         |
| Menus              | メニュー       | Products        | 商品         |
| Stock              | 在庫           | Purchasing      | 仕入れ       |
| Ingredients        | 材料           | Payouts         | 入金         |
| Payments           | 決済           | Costs & margins | 原価と利益率 |
| Inbox              | 受信トレイ     | Agents          | エージェント |
| Settings           | 設定           | Integrations    | 連携         |
| Workspace          | ワークスペース | Organisation    | 組織         |
| Approve            | 承認           | Hand over       | お渡し       |
| Sign out           | ログアウト     | Ask             | 質問する     |
| Permission request | 権限リクエスト | Appearance      | 外観         |

## Phase 1 — the mechanism and the shell (built)

- The shared module, the preference area, `LanguageScope`, `useMessages`, the
  language state, the device hint, the `lang` attribute and the font fallback.
- The account menu: the language choice (`LanguageChoice`, a
  `SegmentedChoice` with the languages by their own names) and the menu text.
- The shell: the sidebar groups and entries, the page tabs, the page titles
  and descriptions, the document title, the top bar (Ask, the sidebar
  toggle), the workspace switcher, the appearance menu, the page search
  (a page name in either language finds the page), the loading frame, the
  preference failure toast and the demo's "Example data" label (the label was
  removed on 3 December 2026).
- Today: the page frame, the To do list, the board cards and the charts.
- Workspace settings: members, roles, invitations and the operational areas.
- The shop pages use the shared module (D1).
- Proof: the browser journey `scripts/frontend-foundation/language-journey.js`
  (`pnpm frontend:journeys --languages`) and the screenshots in
  `output/portal-japanese/`.

## Sweep 2 — the page bodies (built, 3 December 2026)

The owner saw English in the page bodies after phase 1 and asked for another
sweep. Ten helpers translated the pages of phases 2 to 8 at the same time, each
in its own folders:

- About 9,200 strings moved into catalogues: Orders, Order queue, Payments,
  Payouts, the Register, Bakes, Menus, Products, Recipes, Costs, Stock,
  Purchasing, Production requests, the record pages, the Simulator, Devices,
  the Inbox, Agents, Knowledge, Access, Billing, Organisations, the Settings
  tabs, the chat panel, the sign-in and the error pages.
- `foundation/ui/common-messages.ts` holds Cancel, Close, Try again, Copy,
  Unavailable and the task states; the copies in the areas are gone.
- A fixed value from the server (a status, a unit such as `each`, a reason) gets
  its label from a client catalogue keyed by the value.
- Each function or prop that words text takes a required `language`, so the
  type check finds a caller that forgets it.
- The demo's example shop starts in the demo person's language: products,
  ingredients, suppliers, people, notes, agents, mail and chat answers. A
  language change loads the tab again (`apps/portal/src/demo/README.md`).
- The measure: `pnpm frontend:journeys --language-sweep` lists the English
  that each demo page shows in Japanese. Before sweep 2 it listed 2,020
  texts on 32 pages; after it, 105. Those are names, brands, data, URLs,
  units, the content of the menu boards and the language name "English".

## Later phases, page by page

The table is the plan of phase 1. Sweep 2 did the page text of phases 2 to 8;
the agent's part of phase 2 (D8) is still open.

| Phase | Pages                                                                                                                                   | Code (approximate)                                                                  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 2     | Sous Chef: the agent's language (D8), the chat panel, the composer, approval cards                                                      | `surfaces/portal/ui/features/chat`, the chat server                                 |
| 3     | Orders: Orders, Order queue, Payments, Payouts; the Register                                                                            | `areas/commerce/ui`, `areas/cafe/ui` (register, queue)                              |
| 4     | Bakes, Menus, Products, Recipes, Costs                                                                                                  | `areas/kitchen/ui` (bakes, recipes, costs), `areas/cafe/ui`                         |
| 5     | Stock: Ingredients & supplies, Purchasing, Production requests; the record pages                                                        | `areas/commerce/ui` (inventory, entity plane)                                       |
| 6     | Inbox, Agents, Knowledge, Activity, Tests                                                                                               | `areas/inbox/ui`, `areas/brain/ui`, `areas/organisation/ui`                         |
| 7     | The other Settings tabs: Integrations, Checkout, Counters, Vault, API keys, Webhooks, Jev, Billing, Access; sign-in, onboarding, errors | `areas/integrations/ui`, `areas/organisation/ui`, `surfaces/portal/ui`              |
| 8     | Gantry: Simulator and Devices; the kitchen screen in the shop's language (the menu content and the boards moved to Plan 103)            | `areas/kitchen/ui/features/workflow-simulator`, `areas/devices/ui`, `areas/cafe/ui` |

After phase 8, a ratchet (`pnpm lint:portal-text`) counts the English string
literals in JSX outside a catalogue, as the other lints count debts, and
stops new ones.

## Known limits

- Server text stays English until the server has a language: the attention
  rows and blockers of Today in a real workspace (the server words the title,
  the reason and the button, and sends no code), validation errors, the
  statuses that the server words, the notes and formula errors of the Kitchen
  control API, and the counter printer messages.
- Text that only the agent reads stays English: the page views for the agent,
  refused agent commands. Voice sentences that are spoken stay English.
- A menu board shows the shop's content: its text and its prices
  (`formatMoneyMinorEnglish`) do not follow the Portal language.
  [Plan 103](plan-103-menu-languages.md) owns the menu content in several
  languages, for the order page and the screens.
- The Simulator keeps worker names, equipment model names and the physics
  evidence in English. A canvas label keeps the language that was active when
  the scene drew it.
- The legal pages of `public-docs.tsx` stay English.
- The sign-in page shows the device's last language, because no account is
  loaded yet.
- Nobody checked each dialog of each page in a browser. The sweep reads the
  first view of each page only.

## Open decisions

1. Native review. Recommendation: one paid native review after phase 3, when
   the daily pages are in Japanese (about 2,000 strings). Default: no review.
2. An agent tool to change the language (`portal_set_language`).
   Recommendation: no tool; the menu is one click. Default: no tool.
3. The first language of a new account. Recommendation: English, as now; the
   café staff choose 日本語 once. The browser language is a possible default,
   but a shared shop iPad has one browser for several people. Default: English.
