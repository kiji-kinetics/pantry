# Demo mode

`/demo` opens the real Portal on example data, for a presentation. It needs no
sign-in and no server. A link to a page of the demo (below
`/portal/demo-patisserie`) opens it too, so a shared link works in a new tab. No
organisation gets that handle. The real Organisations page lists the demo after
the person's own organisations, and its link opens the demo.

The demo shows only its own pages. When the tab opens any other address, such
as "All organisations", the tab loads that page from Pantry, and the demo ends
(`install.ts`). `/demo/exit` still goes to the Organisations page.
`surfaces/portal/ui/demo-organisation.ts` holds the demo's address and its
Organisation, for the demo and for the real Portal.

- `install.ts` starts it: the clock, the session cookie of the demo paths,
  the backend and the reload of a page outside the demo. It also takes away
  the bench timers of the load before, because their ends are times of the
  clock before. `bootstrap.tsx` loads this folder only for a demo, as its own
  chunk.
- `backend.ts` answers each request of the Portal. No request of a demo tab
  reaches Pantry: a path with no answer gets `404 not_in_demo`, and a live
  socket never opens.
- `shop.ts` is the one state of the shop: the orders, the counter stock and
  the bakes. A sale at the Register changes Today, Orders and the counter.
  Two of the open orders are gifts (`gifts`): one with a noshi, a name and a
  card, and one with a card only. The Order queue, Orders and the packing
  slip of each order read them.
- `catalogue.ts` is the menu, the recipes and the supplier prices of
  `PATISSERIE_ITEMS`, the same records that `configure:patisserie-menu` writes.
- `parts.ts` is the parts of the shop: the shortcrust, a recipe that the five
  pies use as an ingredient. A real shop gets no part from the menu records.
  `flavours.ts` makes the eight financiers one set of flavours.
  `recipe-methods.ts` is the method of each recipe, with the time of a step
  for the preparation timeline.
- `generate/` makes the records that nobody writes by hand: the orders of a
  day, and the lots, the movements and the reservations of each stock row.
- `shop-photo.ts` gives the address of a storefront photo. `media-id.ts` is the
  image library: the build also puts each photo at `/demo-media/<media ID>`,
  where the board editor reads an image of the shop.
- `workflows.ts` keeps the recipe workflows of the Simulator: the applied
  revisions and one draft room for each, so the Workflow shows its graph.
- `preferences.ts` keeps the demo person's preferences in the tab's storage.
  `language.ts` reads the language when the demo starts.
- `voice.ts` shows the voice button at the foot of each page, with voice
  control off for the workspace. Each voice request gets Pantry's
  `voice_disabled` refusal, so the session stops before it opens the
  microphone or loads a voice file, and no command reaches a speech engine.
- The other files give the answers of one area each.

## Languages

The demo builds its shop in the demo person's language, English or Japanese:
the products, the menu, the ingredients, the suppliers, the mail, the chat
answers and the work of the agents.

- A language change in the account menu starts the demo shop again: the tab
  loads again after the save answer, so each record of a tab has one language.
  A sale or a bake of the old tab is gone.
- IDs, amounts, times and the seeds of the generators are the same in both
  languages, so the same day gives the same orders.
- A file keeps its Japanese beside its English: a `defineMessages` catalogue
  for its own texts, and a list keyed by the record's ID for the records of
  `catalogue.ts` (`localText`). `PATISSERIE_ITEMS` stays English, because
  `configure:patisserie-menu` writes it to real shops.
- Brand names stay as they are: Demo Pâtisserie, Sous Chef, Kiji Checkout.

Rules:

- The data is an example. No file here names a real customer, a real supplier
  or a real mailbox. No label marks the demo: the owner removed it on
  3 December 2026.
- The figures come from the shop's state and from each other. A page must not
  hold a second copy of a figure.
- The clock starts at 14:20 of today, so a page is never empty before the
  shop opens. The same day gives the same orders on each load.
- When a page gets a new read, add its answer here. `pnpm frontend:journeys
--portal` runs `demo-journey.js`, which opens each page of the sidebar and
  fails on a read with no answer. `--demo` runs only that journey.
- The journey opens the first tab of a page. A tab that has a read of its own
  needs a line in the page list of the journey, such as `agents?view=activity`.
- `activity.ts` answers the execution of each Case ID, also of one that it does
  not list. A page can thus link to a Case without a record there.

## The generators

A generator in `generate/` is a function of the shop's state, the clock and a
seed. It keeps no state, and it gives the same records on each load.

- `random.ts` gives the numbers. Start each stream with the name of its
  generator and what it makes: `numbers("orders", dayStart)`. A new generator
  then changes no record of another one.
- `orders.ts` makes the orders of a day from its date.
- `stock.ts` makes the history of a stock row. The bakes and the orders of the
  shop decide most of it: a sale at the Register holds its pieces until the
  hand-over, and it shows as a movement of the product and of each ingredient.
- `bake-days.ts` makes one day of a counted product: the pieces sold, the
  sell-out, the asks, the pieces lost after it and the waste. The Sell-outs
  view (`sell-outs.ts`) and the bake plan (`bake-plan.ts`) read the same days.
  The last same weekdays of tomorrow follow the stories of the plan's
  examples, so the two views agree on them.

To fill a page that shows an empty state:

1. Find the state that the page cannot show. `STATUS_LABELS` of a page, or the
   union in its contract, lists them.
2. If the state follows from the shop, such as a reservation from an open
   order, add a generator that reads `DemoShop`. Do not write a second list.
3. If no menu item can have the state, add one record for it to
   `catalogue.ts`, such as the archived products. Say in a comment which state
   the record shows.
4. Add the state to `demo-journey.js`, and run the journey on a local Portal:
   `PANTRY_PORTAL_URL=http://localhost:3103 pnpm frontend:journeys --demo`.

Three agents work in the shared documents (`agent-cursors.ts`): Sous Chef, the
menu agent and the purchasing agent each show at a real cell of the Costs sheet
and at a real element of each menu board, in their own colour, and go to their
next target every few seconds. No cursor travels between targets, and no edit
lands.

The chat of the demo answers from `shop.ts`, and no model runs. The agents of a
real shop get no tool for the demo, because it has no record that they could
read or change.
