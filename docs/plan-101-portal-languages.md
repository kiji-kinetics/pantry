# Plan 101 — Portal languages

Status: phase 1 is live since 2 December 2026, and sweep 2 (the page bodies of
phases 2 to 8) since 3 December 2026. On 9 December 2026 the later phases were
built: Sous Chef answers in the person's language (D8), and the text that the
server words has Japanese on each page that shows it (see "Later phases, page
by page"). The `lint:portal-text` ratchet stops new English text in a
component. A native review is still open.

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
- The preference matters for a short message, a message with English
  product names, and the text that the agent starts: a question and its
  choices, a title, a summary. Phase 2 gives the agent the person's
  language: a Portal chat turn and a Slack turn read the `language` document
  of the person (`readPersonLanguage`: one D1 read, no write) and add one
  line to the turn's text (`answerLanguageInstruction`). Slack uses the
  Pantry person that the Slack account links to.
- English adds no line. The turn of a person who chose nothing is the turn
  of before, so the English answers and the token count do not change.
- The line is part of the turn's text, not of the system prompt. A Slack
  thread has several authors, and a Session keeps the instructions that it
  started with (the instruction digest of its checkpoint).
- A text for other readers keeps the language of its readers: the line says
  so for an email to a customer and a Slack post.
- Turns with no person stay as they are: a schedule, a cue, an email or
  WhatsApp turn. A post to a Slack channel that the server starts (a
  permission notice, a device alert) stays English: a channel has several
  readers. See open decision 4.
- The agent gets no tool to change the Portal language. The language is a
  display preference, as the appearance is, and the agent has no tool for
  the appearance either. See "Open decisions".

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

Sweep 2 did the page text of phases 2 to 8. On 9 December 2026 the later
phases did the rest: the agent's language and the text that the server words.

The mechanism for the server's text: a list of `defineServerTexts`
(`@kiji-kinetics/std/language`) for each subject, in
`packages/control-api/src/texts/`. The English sentence is the key, and a
sentence with values is a template (`"{count} trays are late."`). The server
marks each sentence with `.text`; its type refuses a sentence without
Japanese, and it returns the same English, so the English output, the agent's
text and the English journeys do not change. A component shows
`.in(language, text)`. A text that no list has stays as it is.

| Phase | Pages                                                                              | State (9 December 2026)                                                                                                                                                                                                                                                                              | Proof                                                                            |
| ----- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 2     | Sous Chef: the agent's language (D8), the chat panel, the composer, approval cards | Built. A chat turn and a Slack turn carry the person's language. The chat's notes, failures, refusals, progress, tool steps and model menu, and the capability names of the permission prompt and the approval card, have Japanese (`chat`, `chat-requests`, `chat-tools`, `models`, `capabilities`) | `e2e/sous-chef-language.test.ts`; browser: a failed chat turn, a capability name |
| 3     | Orders: Orders, Order queue, Payments, Payouts; the Register                       | Built. The Orders refusals (`orders`) and the sentence of each control error code (`CONTROL_ERROR_TEXTS`)                                                                                                                                                                                            | Browser: a refused approval shows its control error                              |
| 4     | Bakes, Menus, Products, Recipes, Costs                                             | Built. The Bakes refusals, run problems and holds (`bakes`). The Recipes and Costs routes send codes, and the client words them                                                                                                                                                                      | Browser: a refused bake (a template inside a template)                           |
| 5     | Stock: Ingredients & supplies, Purchasing, Production requests; the record pages   | Built by sweep 2. These routes send codes; no server sentence reaches these pages                                                                                                                                                                                                                    | `--language-sweep`: no English left but names and data                           |
| 6     | Inbox, Agents, Knowledge, Activity, Tests                                          | Built. The reply sources of a draft (`inbox`) and the Case titles of Activity (`brain`)                                                                                                                                                                                                              | Type check; no journey (the demo has no such data)                               |
| 7     | The other Settings tabs; sign-in, onboarding, errors                               | Built. The Access labels and decision explanations (`access`), the error sentences (phase 3)                                                                                                                                                                                                         | Browser: a capability name on Access                                             |
| 8     | Gantry: Simulator and Devices; the kitchen screen                                  | Built. The device activity (`devices`), the scenario and server physics refusals (`kitchen-scenarios`). The kitchen screen opens for a signed-in person and shows that person's language (open decision 5)                                                                                           | Browser: the activity of a device                                                |

The browser proofs are `server-text-journey.js` (Today and a control error on
the Portal fixture) and `server-text-preview-journey.js` (Access, a failed
chat turn, a bake refusal and a device's activity on the dev previews), in
`pnpm frontend:journeys --languages`. Each step checks the Japanese for 日本語
and the unchanged English for English, with a screenshot in
`output/portal-japanese/`.

The ratchet `pnpm lint:portal-text` (`scripts/check-portal-text.mjs`) counts
the English text that a component writes itself outside a catalogue: 688
texts in 60 files on 9 December 2026, most of them names, the legal pages and
the physics evidence of the Simulator. It found and fixed the hints of a menu
board, the earlier price of a deal and the pairing page of a shop screen.

## Known limits

- Text that the server words and no list has stays English: the agent-only
  refusals, the end reasons of a bake proposal, the bake plan's
  `reasonText` (the drawer words the reasons itself), the 25 refusals of the
  customer scenarios, product workflows and analytics replay (no page shows
  them), the OAuth callback popup (server HTML), and a value that is data (a
  name, a code, an engine reason).
- An answer of the agent and a person's own text stay as written. A Case
  title of Activity that a person wrote and that starts with "Change " gets
  the Japanese frame of the `Change {name}` template around the English rest.
- Posts to a Slack channel that the server starts (permission notices,
  device alerts, the bake deadline card) stay English: a channel has several
  readers (open decision 4). Email and WhatsApp turns have no Pantry person.
- Text that only the agent reads stays English: the page views for the
  agent, refused agent commands. Voice sentences that are spoken stay English.
- A menu board shows the shop's content: its text and its prices
  (`formatMoneyMinorEnglish`) do not follow the Portal language.
  [Plan 103](plan-103-menu-languages.md) owns the menu content in several
  languages, for the order page and the screens.
- The Simulator keeps worker names, equipment model names and the physics
  evidence in English. A canvas label keeps the language that was active when
  the scene drew it.
- The legal pages of `public-docs.tsx` stay English.
- The sign-in page shows the device's last language, because no account is
  loaded yet. A shop screen's pairing page follows the device's language.
- The Japanese page names are in two places: `foundation/ui/page-names.ts`
  and the page names of `texts/chat-tools.ts` (the chat's "Open page" step).
- Nobody checked each dialog of each page in a browser. The sweep reads the
  first view of each page; the server text journeys read one sentence of
  each list that a fixture can show.

## Open decisions

1. Native review. Recommendation: one paid native review now that the daily
   pages and the server's sentences are in Japanese (about 11,000 strings in
   all; a review of the daily pages first, about 2,500). Default: no review.
2. An agent tool to change the language (`portal_set_language`).
   Recommendation: no tool; the menu is one click. Default: no tool.
3. The first language of a new account. Recommendation: English, as now; the
   café staff choose 日本語 once. The browser language is a possible default,
   but a shared shop iPad has one browser for several people. Default: English.
4. A shop language for text with several readers: Slack channel posts that
   the server starts, schedule and cue turns of the agent. Recommendation: a
   workspace setting "shop language" later, when a shop in Japan uses Slack;
   cost about one day (a setting, one read per post). Default: English.
5. The kitchen screen "in the shop's language". It opens in the Portal for a
   signed-in person, so it shows that person's language today.
   Recommendation: keep it; a shared tablet is signed in as one person, who
   chooses 日本語 once. Default: the person's language.
