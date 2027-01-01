# Plan 97 — Kitchen order screen: lines, stations and the paired tablet

Status: the order tickets, the full screen and the signal socket are built
([CAFE-01](specs/areas/cafe/01-menus-boards-and-the-order-queue.md), "The order queue and
the pickup board"). Line marks, stations and the tickets on a paired kitchen screen are
not built.

Owner: Café.

## Goal

In a shop with more than one station, each screen shows only the lines that its station
makes. The order becomes ready when the last station finishes. The screen on the kitchen
wall needs no sign-in of a staff member. A shop with one barista needs nothing of this
plan.

## Facts that the design needs

- A preparation ticket has one station, the first active one of the location, and it
  completes as a whole. Nothing holds "this line is made".
- A line of `commerce.pickup-queue.v2` has no line id and no menu section
  (`packages/commerce-contracts/src/records/api-pickup-queue.ts`). The queue and its entries
  are open objects, but **a line is a strict object**: an old reader refuses a new field.
  So first release the reader (the Platform) with an open line, then the engine.
- The engine has no move back from `ready_for_pickup`. A wrong "Ready" calls a customer too
  early.
- A paired kitchen screen can already read the queue and its socket, and can send
  `order_queue.advance` and `sold_out.mark` (`foundation/control/worker/shared-screen.ts`).
  Its page `/kitchen` (`surfaces/portal/ui/features/kitchen-mode`) shows no tickets.

## Design

### Line marks (the commerce engine)

- A table `pickup_line_mark` holds the merchant, the fulfillment, the line item and the
  time. It follows `menu_sold_out_mark`: no feed event, no stock movement and no change of
  the order.
- `POST …/food-service/pickup-line-marks` sets or clears marks. The marks of a pickup go
  away when it completes or is cancelled.
- A mark is work state and not a receipt. The ticket still completes as a whole when the
  order is ready, and the stock moves then.
- Each line of the queue gets `lineItemId`, `sectionId` (or null) and `done`.

### Stations

- A station is a set of menu sections that a person chose on a screen. The choice stays on
  that device. There is no station table and no setup of the shop.
- `sectionId` comes from the menu revision that the order names. A line with no section, or
  with a section that no longer exists, appears on every screen. No line is ever hidden
  from all screens.
- **Done** on a station sends the action `station_done` with its line ids. The server marks
  them. If each line of the order is then marked, the server also runs the steps of
  `ready`. The server decides, so two stations that finish together cannot both leave the
  order open.

### The screen

- The button is **Done** while another station still has lines of the order, and **Ready**
  when this station has the last ones.
- A tap on a line strikes it out, and a second tap puts it back. A line tap is optional:
  **Ready** works with no line tapped.
- Only a screen that shows all orders has **Hand over**.
- **Done** has the same hold of 5 seconds with **Undo** as **Ready**
  (`kitchen-moves.ts`). A line tap needs no hold, because a second tap takes it back.

### The tickets on the paired kitchen screen

- `/kitchen` gets the tickets as one more view. It uses `useOrderQueue` and `OrderTicket` of
  `areas/cafe/ui/features/order-queue/`, with no second copy.
- The paths of line marks join the list in `shared-screen.ts`. The screen gets no other
  right.
- The activity names the screen and not a person.

### Agents

- `order_queue_read` gives the section and the mark of each line.
- `order_queue.advance` takes `station_done`. A new operation marks or clears one line, with
  the capability `commerce.order_queue.advance`. An agent's move has no hold.

## Steps

1. The Platform reads an open line. Release it.
2. The engine: the table, the route, the fields of a line, and `station_done`.
3. The station choice and the line taps on the full screen, and the agent's operation.
4. The tickets on `/kitchen`.

The cost for 100 orders a day with 3 marks each is about 9,000 rows in 30 days, about
USD 0.01. A shop with no open screen reads and writes nothing.

## Proof

One journey with two screens and one shop:

- Two stations finish one order at the same moment. The order becomes ready one time, and
  the stock moves one time.
- A line whose section was deleted is on both screens.
- Another tablet hands over an order during the hold. The screen says that another screen
  moved it.
- A viewer is refused. The chat agent marks a line and finishes an order for an operator.
- A paired screen shows the tickets, moves an order and reads no other page.

Two checks wait for the live shop, and no code waits for them: the time from payment to
screen for 10 real orders (target: 3 seconds median, 10 seconds at worst), and one hour on
a real tablet with the sound on.

## Decisions for the owner

1. **When to build it.** Default: wait until a shop has two stations or a wall tablet. A
   second shop must not use a tablet with a staff sign-in, because that sign-in opens the
   whole Portal.
2. **Notes of a buyer on a ticket.** Default: none. A buyer writes the text, and staff can
   miss an allergy in a note. The options of an item carry the known choices.
