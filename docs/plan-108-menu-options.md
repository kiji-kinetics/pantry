# Plan 108 — Options for menu items

Status: proposed on 5 December 2026. Nothing is built. Phase 2 needs Plan 103
phase 3, which is on branch `plan-103` and not yet on `dev`.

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

The draft gets one new root map, `modifierGroups`. Each group has an id, a
name, a minimum, a maximum and an ordered list of options. Each option has an
id, a name and a price change in the minor unit of the shop's currency. Each
item gets an ordered list `modifierGroupIds`. The limits are 20 groups in a
menu, 12 options in a group and 4 groups on an item. A name has the limit of
any menu text (`MENU_TEXT_LIMIT`). The maximum is at least 1 and at most the
number of options, as Commerce requires.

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

### D4 — The first draft takes the live options

When an editor opens a draft that has no `modifierGroups` map, and the live
menu pins groups, the menu draft room imports those groups and their item
links in one update. This happens one time. After it, the draft is the
source, and `cafeMenuEntry` no longer keeps the live references. A shop with
no live groups writes nothing.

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
targets, `option_group_name` and `option_name`. The publication sends the
current translations into the Commerce fields of Plan 103 phase 3.

The fixed oat milk text of the order page (`cafeModifierName`) then applies
only to the demo presentation. A shop's own option shows its own name and
its translation.

### D7 — A price change is zero or more

An option adds zero or more to the item price, in the shop's currency. A
negative change, for example "no syrup −¥50", waits for open decision 3.

### D8 — The stock effect of an option is phase 3

In phases 1 and 2, the draft holds no stock adjustments. When the
publication writes a new revision, each option keeps the stock adjustments
of the same option id in the latest revision. A new option has none. Phase 3
adds the stock effect to the draft and to the sheet, with the inventory items
of the shop's stock snapshot.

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
  order costs ¥120 more. A staff member without the menu right asks Sous Chef
  to add an option and is refused. A demo shop opens its draft for the first
  time, gets the live milk group, and its first publication keeps it.
- Phase 3: a latte with oat milk reduces whole milk and adds oat milk in the
  stock, and Costs & margins shows the cost of the option.

## Cost of each tenant

The plan adds no cron trigger, no alarm, no poll and no queue message. The
import of D4 writes one draft update one time, and only for a shop with live
groups. A publication writes one Commerce row for each changed group, and
nothing for an unchanged one. The pinned reads of D2 read more rows only for
a menu that pins an older revision. An idle Organisation costs the same as
today.

## Known limits

- Each Organisation has one menu draft, so the groups belong to its one café
  menu. Groups for a second menu are separate work.
- An option has no photo, no sold-out mark and no stock count of its own. If
  oat milk runs out, a person removes the option or marks the item sold out.
- The Register, the kitchen screen and the receipts show the option names in
  the shop's language (Plan 103).
- Commerce never deletes a revision. A group that no item uses stays in
  Commerce, unused.

## Open decisions

1. Revisions or a new group id for each change (D2). Recommendation:
   revisions, so that the sales of one option stay together. Cost: one
   change to a Commerce command and pinned reads in three readers, about one
   day of work. Default: revisions.
2. The automatic import of the live options (D4) or a button.
   Recommendation: the automatic import, so that the first publication keeps
   the demo's milk choice. Cost: one draft write, one time, for a shop with
   live groups. Default: the automatic import.
3. Negative price changes (D7). Recommendation: not in phase 2. Cost:
   Commerce must then check that a line total stays at zero or more.
   Default: zero or more only.
4. The words on the page. Recommendation: "Options" and "オプション", because
   a guest and a person at the counter know these words. Default: "Options".
