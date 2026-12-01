# Demo mode

`/demo` opens the real Portal on example data, for a presentation. It needs no
sign-in and no server. `/demo/exit` leaves it.

- `install.ts` starts it: the clock, the session cookie of the demo paths and
  the backend. `bootstrap.tsx` loads this folder only for a demo, as its own
  chunk.
- `backend.ts` answers each request of the Portal. No request of a demo tab
  reaches Pantry: a path with no answer gets `404 not_in_demo`, and a live
  socket never opens.
- `shop.ts` is the one state of the shop: the orders, the counter stock and
  the bakes. A sale at the Register changes Today, Orders and the counter.
- `catalogue.ts` is the menu, the recipes and the supplier prices of
  `PATISSERIE_ITEMS`, the same records that `configure:patisserie-menu` writes.
- The other files give the answers of one area each.

Rules:

- The data is an example. The frame shows "Example data" on each page, and no
  file here names a real customer, a real supplier or a real mailbox.
- The figures come from the shop's state and from each other. A page must not
  hold a second copy of a figure.
- The clock starts at 14:20 of today, so a page is never empty before the
  shop opens. The same day gives the same orders on each load.
- When a page gets a new read, add its answer here. `pnpm frontend:journeys
--portal` runs `demo-journey.js`, which opens each page of the sidebar and
  fails on a read with no answer.

The chat of the demo answers from `shop.ts`, and no model runs. The agents of a
real shop get no tool for the demo, because it has no record that they could
read or change.
