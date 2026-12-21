# Plan 108 — Options for menu items

Status: proposed on 5 December 2026; the owner accepted its decisions on the
same day. Phases 1 and 2 are live since 5 December 2026 (release of `dev`
`f1bd0a55f`, 07:04 UTC). Phase 3 is built (6 December 2026). It is on `dev` and
in production (checked on 22 December 2026: the release of `dev` `21e336b50`,
21 December 2026, 06:30 UTC, holds it).

## Goal

A café owner adds the choices of an item in the Portal, for example "Milk:
oat milk +¥100, soy milk +¥80" on a latte. People and Sous Chef make, change,
translate and link these options in the **Items** sheet of the Menu page. After
the next publication, a guest on the QR order page and the staff at the
Register see the same options. A change never changes an order that a guest
already placed.

In code and in Commerce an option group is a "modifier group" and an option is
a "modifier option". The Portal says "Options" (オプション), "option group"
and "option".

## Facts (origin/dev `868e6fbd7` and branch `plan-103` `425371fd2`, 5 December 2026)

- Commerce makes a modifier group with `create_modifier_group_revision`
  (`POST …/food-service/modifier-groups`, scope `catalog:write`). It refuses a
  second command for the same group id with `resource_already_exists`. No
  command changes or retires a group. A recipe is different:
  `create_recipe_revision` adds revision n + 1.
- A group has a name, a minimum and a maximum number of selections, and its
  options. An option has an id, a name, a price change (`priceDelta`) and
  stock adjustments: it can reduce one inventory item and add another. Plan
  103 phase 3 adds `translations` to the group name and the option names.
- A menu entry pins `{ modifierGroupId, revision }`. A menu publication refuses
  a reference that is not the latest active revision of its group.
- The food service resources hold only the latest revision of each resource.
  Three readers then look for the pinned revision: the buyer menu
  (`menus.ts`) hides an entry when it does not find it, checkout planning
  refuses the cart line (`checkout.modifiers.group`), and the Register
  (`counter-register.ts`) sells the item without the group. If a group had a
  second revision, these three readers would disagree.
- An order line keeps a snapshot of each chosen option: the group id and
  revision, the option id, the name, the price change and the stock
  adjustments. The kitchen screen and the receipts read this snapshot.
- No Portal page and no agent tool makes or links a group. The demo seed
  (`cafe-scenario.ts`) makes one group, "Milk", with "Oat milk" for +¥100.
  The Pantry publication (`cafeMenuEntry` in
  `areas/cafe/contract/server/menu-publication.ts`) keeps the references of
  an entry that the live menu already sells. A new item gets no options.
- The menu draft (`@kiji-kinetics/menu-draft-crdt`, Yjs) holds the title,
  the sections and the items, with their Plan 103 translations. Each
  Organisation has one draft, and it publishes the café menu
  `menu_cafe_main`. The **Items** sheet edits it, as a side drawer over the
  board canvas of the Menu page.
- The capabilities `commerce.menu_draft.read` and `commerce.menu_draft.edit`
  guard the draft. Sous Chef has `menu_draft_read`, `menu_draft_edit` and
  `menu_translation_write`. Sous Chef publishes a menu only through a
  proposal that the person approves in the chat.
- The order page names the demo's oat milk with fixed text
  (`cafeModifierName` and the `oatMilk` and `dairyMilk` strings). This text
  replaces the name of any option with the id `modifier_option_oat_milk`.
  The Register drawer says "Customize item" and "(Required)".
- Shopify has no modifier object: its product options make variants. Square's
  catalog, which is the café's card terminal in Plan 90, keeps modifiers in a
  modifier list that items name. Each catalog object has a version, and an
  order keeps the names and prices of its modifiers.

## Decisions

### D1 — The menu draft holds the option groups

The option groups and their links to items are part of the menu draft. The
draft then gives them shared editing, presence, history and the Plan 103
translations. The publication turns them into Commerce groups (D3).

The other choice is a page that changes Commerce directly. It has no shared
editing and no translation states, and a change goes live at once, without a
publication. Recommendation: the draft.

The draft gets one new root map, `optionGroups`: group id → `{ name, order,
minimum, maximum, options }`, and `options` is option id → `{ name, price,
order }`. The price is the price change in the minor unit of the shop's
currency, from 0 to 1,000,000. Each item gets an ordered list
`optionGroupIds`. The limits are 20 groups in a menu, 12 options in a group
and 4 groups on an item. A name has the limit of any menu text
(`MENU_TEXT_LIMIT`). In the draft the maximum is 1 to 12 and the minimum 0 to
the maximum; the publication clamps the maximum to the number of options, as
Commerce requires. Validation does not require a linked group to exist, because
two people can delete and link at the same time; a read drops a missing id.
The menu map gets `optionsInDraft: true` the first time the draft holds
options, and a read gives the groups and the links only then. So an older
draft reads exactly as before.

### D2 — Commerce keeps each revision, and a reader uses the pinned one

- `create_modifier_group_revision` takes `expectedRevision`. Without it, the
  command makes a new group, as today. With revision n, it adds revision
  n + 1, and it refuses a stale write with `stale_resource_revision`, as a
  menu publication does.
- The buyer menu, checkout planning and the Register read the revision that
  the menu pins. The stock snapshot gives the latest revision of each group
  and each older revision that a published menu pins.
- A new revision then changes nothing for a guest until a menu publication
  pins it. An open checkout keeps its quote.
- Until phase 2, the café menu publication of the Portal (`cafeMenuEntry`)
  keeps the groups of each item that the live menu sells, and it pins their
  latest revisions. Without this, a publication after a new revision would
  be refused, because a publication pins only the latest revision.

The other choice is a new group id for each change. Commerce then needs no
change, but the sales of one option split across ids, and so do Costs &
margins (Plan 86) and the sales reports. Recommendation: revisions.

### D3 — The publication writes only the changed groups

For each draft group that at least one item uses, the publication compares
the group with its latest Commerce revision: the names, the limits, the
options, the prices and the current translations. If they are equal, the
menu pins that revision. If they differ, the publication writes a new revision
(D2), or a new group, and the menu pins it. A group that no item uses is not
written.

If a group write succeeds and the menu publication then fails, no menu pins
the new revision, so a guest sees no change. The next publication finds the
revision equal to the draft and pins it. No rollback is necessary.

The publication confirmation lists each price change of an option, for
example "Oat milk: ¥100 → ¥120". It already counts the fields that show
their source text (Plan 103 D6).

As built: one executor (`areas/cafe/contract/server/menu-publication-executor.ts`)
writes the group revisions in order and then the menu, for the Portal
publication and for the agent's approved action, whose signed path carries the
group writes. A failed group write stops it before the menu
(`menu_options_refused` in the Portal). Each group write takes the key of the
publication and the group id, and a retry skips a revision that Commerce
already holds. A group or an option with an empty name is left out. The
Portal answer, the approval card, the Slack card and the agent's proposal
result name each changed or new option price.

### D4 — The first draft takes the live options

When an editor opens a draft that has no options, and the live menu pins
groups, the menu draft room imports those groups and their item links in one
update. This happens one time. After it, the draft is the source, and
`cafeMenuEntry` no longer keeps the live references. A shop with no live
groups writes nothing.

As built: the room runs the import before an editor's socket opens and before
a Sous Chef edit, while the draft has no `optionsInDraft` flag. It reads the
merchant catalog and the food service snapshot, which hold no order history,
takes each group at the revision that the live menu pins, with
its translations as a person's, and links each draft item to the groups of the
live entry with the item's id, or else with the item's product. A failed read
leaves the draft as it is; the next editor tries again.

The other choice is a button "Use the live options". Without the import, the
first publication would remove the demo's milk choice. Recommendation: the
automatic import.

### D5 — The Items sheet edits options in one flat list

Under the sections, the **Items** sheet shows one list, "Options". Each group
is a row with its name, "Choose up to N" and a "Required" switch, and its
options follow as rows with a name and a price change. Each item row gets one
"Options" field: a Base UI `Select` with several values, from
`apps/portal/src/ui`. The sheet has no nested drawer and no expander.

### D6 — Translations follow Plan 103

The group names and the option names are draft texts with `name@<language>`
records. They have the states current, outdated and missing. The translation
sheet lists them after the items. `menu_translation_write` gets two new
targets, `option_group_name` and `option_name`. An option id is unique only in
its group, so the agent names an option `groupId/optionId`. The publication sends the
current translations into the Commerce fields of Plan 103 phase 3.

The fixed oat milk text of the order page (`cafeModifierName`) then applies
only to the demo presentation. A shop's own option shows its own name and
its translation.

### D7 — A price change is zero or more

An option adds zero or more to the item price, in the shop's currency. A
negative change, for example "no syrup −¥50", needs a new decision.

### D8 — The stock effect of an option is phase 3

In phases 1 and 2, the draft holds no stock adjustments. When the
publication writes a new revision, each option keeps the stock adjustments
of the same option id in the latest revision. A new option has none. Phase 3
adds the stock effect to the draft and to the sheet, with the inventory items
of the shop's stock snapshot.

As built (phase 3):

- An option has the key `stock`: at most 8 changes in Commerce's shape, each
  with `kind` (`add` or `reduce`), `inventoryItemId` and `quantity` (`amount`,
  `scale`, `unit`), and one of each kind for an item (`packages/menu-draft-crdt/src/option-stock.ts`).
  A new option gets `[]`. `setOptionStock` replaces the whole list. The menu
  map gets `optionStockInDraft` with the import of D4 and with the first
  option edit of a draft; the import takes the adjustments of the pinned
  revision.
- The one-time fill: a draft of phase 2 (options, no stock flag) reads the
  live options at the same two moments as the import of D4, with the same
  light reads, in the same function. Each option without a `stock` key takes
  the adjustments of the same option in the latest Commerce revision of its
  group (`[]` when Commerce has none), and the flag is set, in one update. A
  failed read writes nothing. An option whose Commerce adjustment the draft
  cannot hold keeps no key.
- An option with `stock` publishes it; an option without the key keeps the
  latest revision's adjustments (the rule of phases 1 and 2). The group
  comparison takes the adjustments in order, with quantities by value and
  unit. Before any write, the shared executor checks each adjustment of each
  written group against the stock snapshot: the item exists, is active, and
  the unit is its base unit. Else nothing is written, and the Portal answers
  409 `menu_option_stock_invalid` with the option names; the approved agent
  action ends `absent`, and Sous Chef's proposal refuses the draft first.
- The Items sheet lists the stock changes under each option row
  (`menu-option-stock.tsx`): "Uses more" / "Uses less", the stock item, the
  quantity in the item's base unit as a decimal text, the unit and Remove,
  then "Add stock change". The stock items come from the GET of
  `commerce/menu-publication` (`stockItems`, the active items of the stock
  snapshot that it reads already).
- Sous Chef: `menu_draft_edit` `set_option_stock` takes the whole list, with
  each quantity as a decimal text and a unit; `menu_draft_read` gives each
  option's `stock` in that shape, or `as_published`, and with `stockItems` set to
  true the shop's active stock items from the light catalog read. No new
  capability.
- Costs & margins: the overview has `options` for each product that a
  published café menu sells with groups (a draft or archived menu does not
  count). The product drawer, the chat view of the page
  and `costs_read` show, for each option, the price change, the net price
  change without the included tax and the channel fee, the cost change of its
  stock lines at each item's effective cost per base unit, and the change of
  the product's contribution (`packages/kitchen-control-api/src/costs-options.ts`).

### D9 — Sous Chef edits options through the draft

`menu_draft_read` returns the groups, the options and the links of each item.
`menu_draft_edit` gets operations to add, rename and remove a group, to set
its limits, to add, rename and remove an option, to set its price change, and
to link and unlink a group and an item. The capability stays
`commerce.menu_draft.edit`; no new capability is necessary.

Sous Chef never publishes. The publication proposal that the person approves
shows the price changes (D3). A person without the menu right stays refused,
and so does Sous Chef in that person's chat (Plan 81).

### D10 — The Register and the kitchen screen

The Register reads the pinned revision (D2). It shows the names in the shop's
language (Plan 103, "Known limits"). The kitchen screen does not change: it
reads the order snapshot.

## Phases

| Phase | What a guest or a person can do after it                                                                                                                                     | Main code                                                                                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | A group can change in Commerce without a change for guests until a menu publication pins the new revision. The buyer menu, checkout and the Register agree.                  | `services/commerce` (food service commands, store, `menus.ts`, spec §21), `areas/cafe/server/counter-register.ts`                                                                                          |
| 2     | People and Sous Chef make, change, translate and link options in the **Items** sheet, and a publication sends them. The live options of a shop come into its draft one time. | `packages/menu-draft-crdt`, `areas/cafe/contract/server/menu-publication.ts`, `areas/cafe/ui/features/content-studio`, `areas/cafe/server/agent-tools/drafts`, `apps/storefront/src/storefront-basket.tsx` |
| 3     | An option changes the stock, for example oat milk instead of whole milk, and Costs & margins counts it.                                                                      | `packages/menu-draft-crdt`, `menu-publication.ts`, Plan 86 workbook                                                                                                                                        |

## Proof

One E2E journey for each phase, on a medium to hard case. Each journey saves
a JSON file of the names and prices that the guest, the Register and the
kitchen screen show.

- Phase 1: a menu pins revision 1 of "Milk", with oat milk for +¥100. The
  shop writes revision 2 with oat milk for +¥120. Before a publication, a
  guest still sees +¥100 and pays it, and the Register still shows the group.
  After the menu pins revision 2, the next guest pays +¥120, and the first
  order keeps +¥100. A second write that names revision 1 is refused.
- Phase 2: the owner of a café menu in Japanese with English adds
  "ミルクの種類" with オーツミルク +¥100 and 豆乳 +¥80 to the latte. Sous
  Chef translates both option names in one call, and proposes the
  publication, which the owner approves. An English guest orders a latte with
  oat milk, and the kitchen screen shows オーツミルク. The owner raises oat
  milk to ¥120: the publication confirmation names the change, and the next
  order costs ¥20 more. A demo shop opens its draft for the first time, gets
  the live milk group, and its first publication keeps it. Built as
  `pi-menu-options.test.ts` and `cafe-menu-options-import.test.ts`. A staff
  member without the menu right stays refused, also for Sous Chef in that
  person's chat: `slack-permission-request.test.ts` covers the capability,
  and the option operations add none.
- Phase 3: a latte with oat milk reduces whole milk and adds oat milk in the
  stock, and Costs & margins shows the cost of the option. Built as
  `pi-menu-option-stock.test.ts`: a draft of phase 2 gets the live adjustments
  of its milk choice in one update when the owner opens it, and a second open
  writes nothing. Sous Chef reads the stock items, adds ミルクの種類 with
  オーツミルク +¥100 that uses 210 ml less whole milk and 210 ml more oat
  milk, and links it to the latte; the owner publishes, and the filled milk
  choice needs no new revision. A latte with oat milk needs 210 ml more oat
  milk and 210 ml less whole milk than a plain one. With pack prices of ¥200
  and ¥300 a litre, the page's calculation gives a cost change of ¥21 and a
  contribution change of ¥68.8 (8 % included tax, 3.2 % channel fee). After
  Sous Chef sets grams on the whole milk, the publication answers
  `menu_option_stock_invalid`, and Commerce gets no new group revision and no
  new menu revision. The artifact is `output/plan-108/pi-menu-option-stock.json`.

## Cost of each tenant

The plan adds no cron trigger, no alarm, no poll and no queue message. The
import of D4 writes one draft update one time, and only for a shop with live
groups. It runs only when a person opens the draft as an editor or Sous Chef
edits it, so an idle Organisation reads and writes nothing for it. While a
draft has no options, each such open reads one D1 row (the merchant binding),
the Commerce merchant catalog and the food service snapshot; neither read grows
with the shop's sales. A publication writes one Commerce row for each changed group, and
nothing for an unchanged one. The pinned reads of D2 read more rows only for
a menu that pins an older revision. An idle Organisation costs the same as
today.

Phase 3 adds the one-time stock fill. It runs only when a person opens a
draft of phase 2 as an editor or Sous Chef edits it, so an idle Organisation
reads and writes nothing for it. The first such open reads one D1 row (the
merchant binding), the Commerce merchant catalog and the food service
snapshot, and writes one draft update (one Durable Object row). The draft
then has the stock flag and never reads for this again. A draft that fails
the read writes nothing, and the next open tries again. A new draft gets the
flag with its first option, so it never needs the fill. The Items sheet's
stock items and the Costs & margins options come from the stock snapshot that
those pages read already: no new read and no write. Over 30 days an idle
Organisation costs nothing more.

## Known limits

- Each Organisation has one menu draft, so the groups belong to its one café
  menu. Groups for a second menu are separate work.
- An option has no photo, no sold-out mark and no stock count of its own. If
  oat milk runs out, a person removes the option or marks the item sold out.
- The Register, the kitchen screen and the receipts show the option names in
  the shop's language (Plan 103).
- Commerce never deletes a revision. A group that no item uses stays in
  Commerce, unused.
- If the stock read fails when an editor first opens a draft, the import waits
  for the next editor. An option edit in that time sets the draft's flag, so
  the live groups do not come in, and the next publication leaves them out.
- The draft does not check a stock change against the shop's items: a gone
  item or another unit shows only at the publication
  (`menu_option_stock_invalid`). The Items sheet offers only the active items
  in their base units.
- The Google Sheet push of Costs & margins leaves the options out.
- An option's cost change counts its stock lines at the effective cost per
  base unit. It does not count a sell-out, a waste rate of the option or the
  share of guests who choose it.

## Decisions of the owner

On 5 December 2026 the owner accepted the four defaults:

1. A change of a group is a new revision of the same group, not a new group
   id (D2). The sales of one option stay together.
2. The live options of a shop come into its draft automatically, one time
   (D4).
3. A price change is zero or more (D7). A negative change needs a new
   decision.
4. The page says "Options" and "オプション".
