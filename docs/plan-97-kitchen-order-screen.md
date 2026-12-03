# Plan 97 — Kitchen order screen

Status: proposed on 29 November 2026. The owner chose design A (tickets) the same
day. D2 to D5 keep their defaults until the owner changes them. Phase 1 is in
production since 29 November 2026, 10:06 UTC (`dev` `3c1df0ac`), and phase 2 since
11:55 UTC the same day (`dev` `7c33186b`). The measurement of 10 orders and the hour
on a real tablet wait for the live shop. Phases 3 and 4 are not built. The file paths
are those of `origin/dev` `27d379d1`, and "Facts from the code" is the state before
phase 1.

Change of 3 December 2026 (owner's choice of mock A): the Order queue page shows the
tickets itself, with the late mark, and the list is gone. The start page is gone:
**Full screen** opens the tickets at once, the late choice is in the header, and
**Exit** replaces **Set up** and "Back to the order queue". Rules 5 and 11 below
read with these changes. A browser gives no full screen to a `dialog`, so the choice
is not in a panel over the screen.
The same day: a ready order on the page is a ticket with its items, and a late
ticket has a pastel edge and label in place of the fill of rule 7.

Owner: Café (spec CAFE-01, "Menus, boards and the order queue").
Follows: [Plan 40B](history/plan-40B-collaborative-menu-editor.md) phase 3 (the
order queue and the pickup board) and
[Plan 90](plan-90-cafe-pos-checkout.md) (the Register).
Mock: [Kitchen Order Screen](https://claude.ai/artifact/2dZ299vHXDxGsoJXKtXd67),
clickable, light and dark, for an 11-inch tablet in landscape.

## Goal

A person who makes drinks or food looks at one screen and knows what to make
next. A paid order appears with no touch and with a sound. The person taps one
button when it is ready.

The screen is the Order queue in a second look, "kitchen". It is not a second
system: it uses the same orders, moves, receipts and agent tools.

Not in this plan:

- A free-text note from the buyer. A buyer writes it, so Plan 89 must label it,
  and an allergy in a note is easy to miss. Modifiers carry the known choices.
- A printed kitchen ticket. Plan 90 phase 5 owns the printer.
- The bake work of Kitchen. The Bakes page owns it.
- A forecast of the time that an order needs.

## Facts from the code

- The Order queue is live (`areas/cafe/ui/features/order-queue/route.tsx`). It is
  one list, and it reads every 5 seconds. It does not pause when it is hidden.
- `Ready` has no way back. `PICKUP_FULFILLMENT_MACHINE` has no transition from
  `ready_for_pickup` to `requested`. A wrong tap today calls a customer too early.
- The queue entry has no line ID, no menu section and no promised time. The order
  line and the fulfillment record have all three (`menuEntryId`, `expectedBy`).
- A buyer can choose a pickup time (`pickupAt`). The queue shows the wait since the
  order, so an order for 15:00 that was placed at 10:00 would look late at 10:08.
- A ticket has one station, and it completes as a whole. Nothing holds "this line
  is made".
- The station of a ticket is the first active one of the location. No menu entry
  names a station.
- Orders from the QR page and from the Register are both pickups, so one queue
  holds both.
- The commerce engine posts each event to Pantry. Pantry then reads the feed and
  signals the paired screens (`signalMenuScreens`). The five-minute reconcile is
  the backstop. A Portal page gets no such signal today. One queued feed read covers
  the posts of the next 60 seconds (`QUEUED_READ_MS`). Phase 1 measures if that
  delays a second order.
- `commerce.pickup-queue.v1` is a strict object. A reader refuses a new field, so
  the Platform must accept the new shape before the engine sends it.

## The screen

The mock shows two designs. A is tickets. B is one list with the oldest order
open. This plan builds A.

Why A: it shows eight short orders at one time. With the seven orders of the mock,
B shows six, and the newest order is below the edge of the screen. A kitchen must
see the new order. B stays the better look for a phone, and the Order queue page
keeps its list there.

Rules of the screen:

1. The oldest order is at the top left. A ticket with more lines is two rows high.
2. A ticket shows the code, the wait, the lines and one button. A modifier has the
   same ink as its item and a heavier weight, because a missed "oat milk" is the
   costly error. It shows no price, no buyer and no channel.
3. The button is **Ready**. On a station screen it is **Done** while another
   station still has lines of the order, and **Ready** when it has the last ones.
4. A tap on a line strikes it out. A second tap puts it back. A line tap is
   optional: **Ready** works with no line tapped.
5. After **Ready**, **Done** or **Hand over**, the ticket leaves and "K-204 is
   ready — Undo" shows for 5 seconds. Pantry sends the move when the 5 seconds
   end, or at once when the person makes the next move or opens Set up. If the page
   closes or the connection is lost before, nothing is sent and the order is still
   in the queue. The code joins **Hand over** when the engine has the move.
6. For 400 ms after a ticket leaves, the screen ignores a tap on a ticket that
   moved. A second tap of the same finger cannot finish the wrong order.
7. A late order has another fill, another edge and the word "late". Colour is
   never the only sign.
8. A new order has a dark edge and the word "New" until a person touches it or one
   minute passes, with one sound. A burst of orders makes one sound.
9. **Hand over** shows the ready codes at the bottom of an all-orders screen. A
   station screen has none.
10. With no connection, the header says so and since when, and the buttons are
    off. The orders that were read stay on screen. The screen keeps no tap for
    later, because a late Ready can be wrong.
11. **Start** once at the start of the day turns on the sound, the full screen and
    the wake lock, because a browser needs a touch for them. The choices (what the
    screen shows, when an order is late) stay on that device.
12. Text is 19 px or larger. A button is 64 px high or larger. A line is 44 px.
13. No scroll for eight short orders. With more, the header says "12 to make" and
    the rest is below.

## Design

### Queue contract (the commerce engine)

`commerce.pickup-queue.v2` is an open object: a reader drops a field that it does
not know, so phase 3 adds its fields with no release order. It adds to each entry
(the two times in phase 1, the fields of a line in phase 3):

- `expectedBy`, and `pickupChosen`: true when the buyer chose the time. A chosen
  time shows "For 15:00" in place of the wait, and the order is late after that
  time. The queue sorts a chosen order by its time less 15 minutes.
- `placedAt`, so the wait does not start again when the stage changes.
- on each line: `lineItemId`, `sectionId` (or null) and `done`.

`sectionId` comes from the menu revision that the order names. A line with no
section, or with a section that no screen shows, appears on every screen. A line
is never hidden from all screens.

### Line marks (the commerce engine)

A table `pickup_line_mark` (merchant, fulfillment, line item, time), in the next
schema version, with the pattern of `menu_sold_out_mark`: no feed event, no stock
movement, no change of the order. `POST …/food-service/pickup-line-marks` sets or
clears marks. The marks of a pickup go away when it completes or is cancelled.

A mark is work state and not a receipt. The ticket still completes as a whole
when the order is ready, and the stock moves then, as today.

### Stations

A station is a set of menu sections that a screen chose. It needs no station
table, and the shop sets nothing up in advance. "Drinks" and "Bakes" in the mock
are section names.

**Done** on a station sends the move `station_done` with its line IDs. The server
marks them. If each line of the order is then marked, the server also runs the
moves of `ready`. The server decides, so two stations that finish together cannot
both leave the order open.

### Freshness

A Portal socket on the Organisation Actor carries a signal and nothing else
(`GET …/commerce/order-queue/socket`, role `operator`, hibernatable, as the paired
screens use). The page reads at each signal and every 60 seconds. The Order queue
page uses the same read, so its 5-second poll ends; the poll returns while the socket
is down. A hidden list stops. A started kitchen screen goes on, so that it sounds
behind another tab.

The slow part was the queue between the engine's post and the feed read: its batch can
wait 5 seconds (`max_batch_timeout`). The post now signals the pages directly. They read
the engine, so they need no feed read. The feed read stays as the backstop.

### Where the code goes

- `areas/cafe/ui/features/order-queue/`: `kitchen-screen.tsx` and its CSS. The read,
  the moves and the refusal text move to one shared `use-order-queue.ts` that the
  list and the tickets use. No second copy.
- The address is `…/order-queue?view=kitchen`. The Order queue page has a button
  **Kitchen screen**. The sidebar gets no new entry.
- `areas/cafe/contract/server/order-queue-commands.ts`: `station_done` and the
  line marks, for the route and the agent tools.
- The baker screen (mock of 28 November) has the same frame, sizes and toast. The
  one that lands second moves them to `foundation/ui`.

### Agents

- `order_queue_read` gives `expectedBy`, the section and the marks of each line.
- `order_queue_advance` takes `station_done`. A new tool `order_queue_mark_line`
  marks or clears one line, with the capability `commerce.order_queue.advance`.
- The 5-second undo is only for a person at the screen. An agent's move is sent
  at once, as today.

## Phases

1. **Measure and show.** Measure the time from payment to screen on the live shop:
   10 orders, the median and the worst. Ship queue v2 (Platform first, then the
   engine), the ticket screen for all orders, late, new with sound, Start, undo and
   the no-connection state. It still polls every 5 seconds. The lines take no tap,
   and Start has no choice of what the screen shows: both belong to phase 3.
2. **Signal.** The Portal socket and the 60-second read. Target: an order is on the
   screen 3 seconds after its payment (median), and 10 seconds at worst. If the feed
   read is the slow part, fix that and do not shorten the poll.
3. **Lines and stations.** Line marks, station screens, `station_done` and the agent
   tool.
4. **A paired kitchen tablet.** A tablet with a kitchen token in place of a staff
   sign-in (decision D2).

Each phase is useful alone. A small shop with one barista needs only 1 and 2.

## Cost for one shop for 30 days

Estimates, with the public Cloudflare prices and 100 orders a day. Journeys count the
reads and the rows; production has not been measured.

| Item                                             | Per 30 days               | Cost   |
| ------------------------------------------------ | ------------------------- | ------ |
| Phase 1: a page open 12 h a day, a read each 5 s | 259,200 reads             | ~$2.14 |
| Phase 2: a read each 60 s                        | 21,600 reads              | ~$0.35 |
| Phase 2: five signal reads for each order        | 15,000 reads              | ~$0.24 |
| Phase 2: a socket sweep each 5 min (existing)    | 4,320 sweeps, 3 rows each | ~$0.08 |
| Line marks: 100 orders a day, 3 marks each       | 9,000 rows                | ~$0.01 |
| A shop with no open screen                       | nothing reads or writes   | $0     |

Most of today's cost is the merchant object: a read every 5 seconds keeps it in
memory for the whole day. Phase 2 adds no cron and no queue message. An open socket uses
the socket sweep that the Organisation Actor has; the sweeps end with the last page.
`idle-tenant-cost.test.ts` must pass with its present budget.

## Proof

One E2E journey, `kitchen-order-screen.test.ts`, with two screens and one shop.
Phase 1 proves the first, third and fifth items, and that this Platform moves an
order of an engine that answers version 1. The chat agent's read of the times is in
`chat-agent-order-queue.test.ts`. The other items come with phase 3:

- A paid QR order and a Register sale both appear. The QR order has a modifier.
- Drinks and Bakes finish one order at the same moment. It becomes ready one time,
  and the stock moves one time.
- An order with a chosen time of 15:00 is not late at 10:08.
- A line whose section was deleted is on both screens.
- Another tablet hands over an order during the undo. The screen says that another
  screen moved it.
- A viewer is refused. The chat agent marks a line and finishes an order for an
  operator.

A browser journey, `scripts/plan-97/run-browser.py`, proves what a person sees: Undo sends nothing, a closed page
sends nothing, and a double tap finishes one order. Its artifact is the pictures of
each state in light and dark.

Phase 2 has its own journey, `kitchen-order-signal.test.ts`: the time from payment to
the read that shows the order, a quiet catalogue change, a sleeping Organisation, a
revoked role, and the writes of a quiet hour.

One hour on a real tablet in the shop, with the sound on. On 29 November 2026 the owner
waived this hour before the release of phase 1, so it is work after that release.

Update with the code: spec CAFE-01, the commerce spec (the pickup queue section),
the capability note of the agent tool and `docs/runbooks` for the tablet setup.

## Decisions for the owner

- **D1. Which look?** Decided by the owner on 29 November 2026: A (tickets).
- **D2. Who does the screen act as?** Phases 1 to 3: the signed-in staff member, as
  the Order queue does now. It costs nothing, and the receipt names a person. But
  a tablet on a kitchen wall then holds a sign-in that opens the whole Portal.
  Phase 4 gives the tablet its own token that can only read and move orders, and
  the receipt then names the screen. Recommendation and default: start with the
  staff sign-in, and build phase 4 before a second shop uses the screen.
- **D3. When is an order late?** Default: 8 minutes, with 5 and 12 as choices on
  each screen. A chosen pickup time overrides it.
- **D4. Undo time.** Default: 5 seconds. The customer's pickup board shows "ready"
  that much later. A move back from ready in the engine would remove the delay, but
  it must also return stock and tickets. It is not worth it for a wrong tap.
- **D5. Buyer notes.** Default: none (see "Not in this plan").
