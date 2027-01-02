# PRT-01 — The Portal

The Portal is the operator app of Kiji Pantry. A person signs in, chooses an
Organisation and a workspace, and runs the shop from one persistent shell. The shell
holds the navigation, the page search, the account menu, the appearance control and the
chat beside the page. The Portal shows typed views from the control API, and the server
decides each permission. Each product area owns its pages and its records. This spec
owns the shell, the page patterns, the design rules and the way that a page reads and
changes data.

## What it does

### Addresses

The Worker serves the Portal build as static assets, with a single-page fallback. The
paths `/v1/*`, `/hook/*`, `/slack/*`, `/health`, `/__scheduled` and
`/cdn-cgi/local/scheduled` go to the Worker first. Without a session, each Portal
address shows the sign-in page. In the table, `W` is
`/portal/:organisationHandle/:workspaceHandle`.

| Address                                             | What opens, with a session                                                                |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `/`, `/sign-in`, `/portal`                          | The Organisation list                                                                     |
| `/portal/:organisationHandle`                       | Today of the workspace that this browser used last, or of the first workspace             |
| `W`, `W/<segment>`                                  | Today, or the page of that segment                                                        |
| `W/products/:id`, `W/orders/:id`, `W/suppliers/:id` | The detail page of one record                                                             |
| `W/orders/:id/packing-slip`                         | The packing slip of one order. Another segment after a record is "Page not found"         |
| `W/access/capabilities`, `W/access/data-flow`       | The two subviews of Access and data flow                                                  |
| `W/commerce`, `W/content`, `W/operations`           | Today. These pages are retired, and their old links stay valid                            |
| `W/takings`                                         | A replacement redirect to `W/payouts`                                                     |
| Any other address                                   | An in-shell page: "Page not found", "Organisation unavailable" or "Workspace unavailable" |

A handle has at most 63 characters and matches `^[a-z0-9]+(?:-[a-z0-9]+)*$`. A record id
in an address is URL-encoded two times, so an id can hold a slash.

`apps/portal/src/bootstrap.tsx` starts these entries before the Portal code loads:

| Entry                                                                                                   | Purpose                                                                               |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `/portal/square-pos-return`                                                                             | Returns from the Square Point of Sale app to the Register, with the answer of the app |
| `/workflow-simulator`, `/bakery`, `/floor-plans`, or an address with `?demo=1` other than the one above | The workflow demo, with no sign-in                                                    |
| `/docs/privacy`, `/docs/terms`, `/docs/deletion`, `/docs/contact`                                       | The public policy pages                                                               |
| `/identity/link`                                                                                        | The page that links a Slack account to a Pantry person                                |

The build has three more HTML entries: `tv.html` (a paired menu screen),
`eagle-rehearsal.html` and `linea-rehearsal.html`. It also ships
`public/approval-signed-in.html`, the return page of the approval sign-in popup. The
other HTML files in `apps/portal` are development pages, and the production build leaves
them out.

### Pages and navigation

`WORKSPACE_PAGE_DESCRIPTORS` in `foundation/ui/route.ts` is the one list of pages. It
gives each page its segment, navigation label, title, description, surface area (`group`)
and optional detail record. It has 32 page values. `WORKSPACE_NAVIGATION` in the same file
puts 28 of them in the thirteen entries of the sidebar, in four groups:

| Group     | Entry          | Pages, with the segment                                                                                                                                                                      |
| --------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today     | Today          | Today (none)                                                                                                                                                                                 |
| Pantry    | Orders         | Orders `orders`, Order queue `order-queue`, Payments `payments`, Payouts `payouts`                                                                                                           |
| Pantry    | Register       | Register `register`                                                                                                                                                                          |
| Pantry    | Hours & roster | Hours & roster `shop-hours`                                                                                                                                                                  |
| Pantry    | Bakes          | Bakes `bakes`, Production requests `production-requests`                                                                                                                                     |
| Pantry    | Menu Designer  | Menu Designer `menus`                                                                                                                                                                        |
| Pantry    | Products       | Products `products`, Recipes `recipes`, Costs & margins `costs`, Discounts `discounts`                                                                                                       |
| Pantry    | Ingredients    | Stock levels `inventory`, Purchasing `suppliers`                                                                                                                                             |
| Gantry    | Simulator      | Simulator `workflow-simulator`                                                                                                                                                               |
| Gantry    | Devices        | Devices `devices`                                                                                                                                                                            |
| Workspace | Inbox          | Inbox `inbox`                                                                                                                                                                                |
| Workspace | Agents         | Agents `agents`, Knowledge `knowledge`                                                                                                                                                       |
| Workspace | Settings       | Integrations `integrations`, Checkout `checkout`, Counters & payments `terminals`, Vault `vault`, Jev `jev`, Billing `billing`, Access and data flow `access`, Workspace settings `settings` |

"Pantry" holds its entries in three sets, one for each job, with a gap between two
sets: Orders, Register, Hours & roster and Bakes (what people order, when the shop is open and who works, and what the shop still makes), Menu Designer
(the design of the menu), and Products and Ingredients (what the shop sells, with its
recipes and margins, and what the shop buys, with its stock levels and purchasing). A
production request asks for a batch of a product, so it is a tab of Bakes. The stock of
a product is on Products and Bakes; Ingredients holds the stock of ingredients and
supplies only.

The sidebar link of an entry opens its first page. No address changed when the entries
replaced the product tabs. The surface area of a page (Commerce, Café, Kitchen, Workspace,
Agents or Settings) is not its entry: a chat shows it as the place where the chat started.

The other four pages have no navigation entry:

- `chat` opens from the **Ask** control.
- `brain` and `tests` redirect to Knowledge, in the view that the old link names.
- `activity` redirects to the Activity view of the Agents page.

`PAGES` in `surfaces/portal/ui/pages.tsx` gives each page value one render function, so the
type check refuses a page without one. Page code loads on demand.

### The workspace shell

- **Rail.** Above 1160 px, the sidebar is a rail of 252 px that collapses to 57 px over
  200 ms. The browser keeps the choice in `pantry:sidebar-expanded`.
- **Drawer.** At 1160 px and below, the sidebar fills the screen under the top bar. It
  starts closed. A navigation link, or a page that the search opens, closes it. The
  opening of the search and the Organisation and workspace switcher do not close it. A click with a modifier key stays with the browser. The drawer does not change the
  stored rail choice.
- **Sidebar head.** It holds the Kiji Pantry brand, the Organisation and workspace
  switcher, and the search button ("Search", `⌘ K`). The brand and the workspace switcher
  open the Organisation list ("All organisations").
- **Workspace menu.** The switcher opens one list, a little wider than the sidebar: a
  find field, each Organisation as a plain heading with its clickable workspaces under it
  (the current Organisation first), and "All organisations". Organisation names are not
  links. The find field finds a workspace in any Organisation, and each result names its
  Organisation.
- **Entries.** The sidebar shows twelve entries in four groups. The headings "Pantry"
  and "Gantry" name the two groups of the shop: the pages of the shop day, then the
  Simulator and the Devices. Today stands above them with no heading. A thin line
  separates Inbox, Agents and Settings, which have no heading. The collapsed rail shows
  a thin line in place of each heading. An entry is active while one of its pages is
  open. The count of what waits on the pages of an entry shows on the entry.
- **Page tabs.** A page of an entry with several pages shows the name of the entry as its
  title, and the pages of the entry as a strip of tabs under the title (`PageTabs`,
  `WorkspacePageHeading`). Each tab is a link to the address of its page, and the tab of
  the open page has `aria-current="page"`. A tab keeps the chat open, as a sidebar link
  does. The strip wraps on a wide page. At 720 px and below it is one row that scrolls,
  with the open tab in view. The tabs inside a page are underlined text (`ViewTabs`, on
  Bakes and on Purchasing), so the two levels look different. A page can put the
  actions of the whole page at the end of the row of its tabs (`PageHeadingActions` in
  `foundation/ui/page-heading-actions.tsx`; the shell connects the heading and the page
  with `PageHeadingActionsScope`). Costs & margins puts its sheet actions there. A product, order or
  supplier record and the Inbox head themselves and show no tabs. The Agents page draws
  its own title and shows the tabs alone.
- **Sidebar foot.** The account (the avatar with the usage ring, the name and the mark
  for waiting permission requests) and the appearance control stand at the foot. The
  foot stays in view while the pages scroll.
- **Collapsed rail.** The tabs become three icons, the search an icon, and the foot the
  avatar under the appearance icon. Each control keeps its accessible name, and a tooltip
  beside it gives the name.
- **Counts.** Knowledge shows the Brain items to review. Access and data flow adds the
  held outputs to the permission requests that this person may decide. It counts the
  held outputs also for a person who may not decide requests. A count of zero shows no
  number. The list reads again every 60 s while the tab is visible.
- **Top bar.** It is 48 px high and holds **Ask** alone, and the voice button before it
  while voice control is on and the chat is closed. The button has its own place in a
  row, so it covers no control of a page. In drawer mode the bar also holds the
  sidebar toggle, which carries the mark for waiting permission requests while the
  drawer is closed. In rail mode the toggle is in the sidebar head.
- **Docked and canvas pages.** Above 1160 px, a page can draw the voice button and
  **Ask** in its own top row (the Inbox does). The top bar then goes. A canvas page, such
  as the board editor, also hides the rail and draws all the console tools (search,
  appearance, the voice button, **Ask** and the account), but full-screen chat keeps the rail. At 1160 px and below, the shell keeps
  its top bar and its drawer.
- **Account menu.** It opens upward from the sidebar foot, with the width of the foot.
  Its title is the name, the usage line and a bar for the same percent; the usage reads
  again every 60 s. Under it are permission requests with their count, the docs (a new
  tab) and sign out, each with an icon. Escape closes it and returns focus to the avatar.
- **Focus, title and toasts.** A route change moves focus to the page `h1`, or to the
  main element if the page has no `h1`. While the chat is open, a route change does not
  move focus. Each workspace load moves focus, also on the chat route. A workspace page
  has the title `<page> · <workspace> · Kiji Pantry`. The shell mounts one Sonner stack
  at the bottom right. A preference failure toast appears at the top center.
- **Bench timers.** The shell shows each timer that a baker started on a recipe card
  (KIT-03) in one strip, on each workspace page (`BenchTimerStrip`). The strip floats at
  the foot of the page column, at its start. A running timer shows its recipe and step, the time that is left and a cancel button.
  A timer at its end says "Time is up" and stays until a person presses Stop. The name
  of a timer is a link to the card that started it. A live region says each end to a
  screen reader. With no timer the strip has no box. The phone drawer hides it.
- **Strong sign-in.** An approval of a commerce action and each step of level 4 (FND-12)
  ask for the passkey of the person, in the same press. With no passkey, or after a
  cancel, `StrongSignInDialog` offers the passkey and Google. Google opens in a window
  from the button, and the dialog then offers to make a passkey. **Passkeys** in the
  account menu lists, adds and removes them (FND-06).
- **Commerce actions.** On each workspace page, a `?commerceAction=<nonce>` link opens
  the action status. An approval on the action status also executes the action.
  An answer that comes after the person opened another organisation changes nothing on
  that page: a notice says that the action waits in its own organisation.
- **Onboarding.** When a workspace opens, the shell evaluates readiness if it needs a
  new check. If a `configuring` workspace is ready, the shell starts activation. During
  activation, it reads the projection at intervals from 500 ms up to 3 s. On Today, the
  sidebar footer shows the onboarding steps until the workspace is active or archived.
- **Other views.** An account invitation address replaces the page for a signed-in
  person. On the Organisation list, an organisation name is plain text and only the
  workspaces under each organisation open a workspace; a `support_admin` also gets tools
  to inspect and archive an ownerless older Organisation.
- **Kept views.** `BakeryWorkspaceReveal` keeps the Kitchen workflow scene mounted and
  hidden after its first open. While the chat is open, the scene can replace the current
  page, with a button that returns to it. Only the view on screen holds the console
  tools: a hidden Simulator gives the sidebar and the top bar back. The shell mounts `VoicePageMark` when the chat
  is open or voice control is on.

### Page search

The search button in the sidebar head, `⌘K` and `Ctrl+K` open one modal dialog
(`surfaces/portal/ui/workspace-search.tsx`). It searches the 30 pages of the navigation
by label, title, segment, description and entry. Each entry with several pages shows one
time, as a heading over its pages; the entries with one page (Today, Register, Hours & roster,
Menu Designer, Simulator, Devices and Inbox) share the heading "Pages".
An exact label comes first, then a label that starts with the query; the heading of the
best match leads. It searches no records and no provider data.
Arrow keys, Home and End move the active option, and Enter opens it. Escape or the Esc
button closes the dialog and returns focus to the control that opened it, or to the
search button. A footer shows these keys: ↑ ↓ Navigate, ↵ Open and Esc Close.

### Chat beside a page

Operators can open **Ask** on Register, Order queue and Production requests.
Each message carries the current page. The chat is private and shows no workspace
directory or history search. An operator can stop a response and answer a card
that they have permission to decide. The shop's tool permissions still apply.
When an operator opens a conversation link without a return address, the server
checks that the conversation is private to that operator. The Portal opens it
beside the last supported page recorded with the operator's latest message.

**Ask** opens the `chat` route and keeps the address of the page in the router state
(`chatReturnPath`). The page stays on screen, with the record that it has open, such as an
order or a product. A page link, a record link (`PageLink` of `foundation/ui`) and the
back link of a record page then move the page beside the chat and keep the chat open.
Closing the chat returns to that page. Full-screen chat
starts with the rail collapsed. An expansion there does not change the stored rail
choice. FND-03 and FND-09 own the conversation and the screen context.

### Today

Today is the first page of a workspace. It shows the shop now, what needs the person,
then how the shop does. A line at the top says the day and how many rows wait.

**The strip** is one row of tiles (`GlanceStrip`, `GlanceTile` in
`foundation/ui/charts.tsx`), for a look from across the room. A tile is a name, one large
figure, one small picture and one short line, and it opens the page of its part. The
figure and the line name each state that the picture shows. On a narrow page the tiles are
two beside each other.

| Tile           | Figure                                                                                             | Picture                                                                                                                                                                                                                             | Opens       | Read                                            |
| -------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------- |
| Kitchen orders | The open pickups of the order queue; with a late order, the late orders, and the whole tile is red | One dot for each order: red is late by the rule of the device (`useLateAfter`), amber waits for staff, green waits for its buyer                                                                                                    | Order queue | `…/commerce/order-queue`, again each 20 seconds |
| To pack        | The open orders of the Pack row                                                                    | One dot for each order: amber ships today or earlier, or has no ship day; gray ships later                                                                                                                                          | Orders      | The open orders read of the Pack row            |
| On the counter | The products that wait for a bake                                                                  | The photos of these products (`StatePhotos`), in a red frame with no bake and an amber one that waits for a bake. With nothing to bake, one dot for each product with a level: blue bakes now, gray is not counted, green is enough | Bakes       | The Bakes read of the Bake rows                 |
| Stock          | The counted items that are low or out                                                              | One dot for each counted ingredient and supply: red is out, amber is low, green is enough                                                                                                                                           | Ingredients | The inventory read of the Order rows            |
| Sales today    | The sales of the day so far                                                                        | The line of the day, and the same weekday of the week before as dots (`PaceSpark`)                                                                                                                                                  | Orders      | The sales timeline of the sales card            |

The dots are large while two rows hold them, and small in three rows after that. A tile
with still more things ends in the number of the rest. A tile whose read runs or failed
shows "–" in place of the figure, and its line says which. A tile with nothing in it keeps
empty dots, or the empty base line of the day. The Kitchen orders tile keeps no socket:
the order queue page is the live view.

**An old number says that it is old.** Today stays open on a screen in the kitchen. When
the timed reads of a tile or a card get no answer, it keeps its last numbers, turns pale
and says "Last update 2:20 PM" (`oldSince` of `useLatestRead`): after a failed read and a
minute at least, or after two timed reads with no answer. A tile with old numbers is not
red. When the read of the page itself gets no answer, a warning line at the top says since
when. When the connection or the tab comes back, the reads that failed or that the tab
missed run at once.

**Waiting for your answer** shows one card for each operation that waits for the person
who reads, from every chat, thread and schedule (`WaitingOperations`, FND-12). A button
names the change, and **Don't change it** refuses it. The line at the top counts the cards
too. Nothing shows while none waits. A new card shows with no reload: while the page is on
screen it keeps the decisions signal socket (FND-12), and it reads the decisions again at
each signal and each minute. With no socket it reads every 15 seconds.

**To do** is one `WorkList` (`foundation/ui/work-list.tsx`). Each source of work gives its
rows with `WorkRows`, and each row starts with its kind. A row is one line: a title, then
one note in muted text, one number at most and one action at most. A Bake row has the
photo of its product before the title. A note that is too long for the line ends in an
ellipsis; on a phone the note is below the title. An action is a write from this page or a
link to the page of the work. A row with nothing to do is not in the list, and a list with
no row says "Nothing needs you now." A source whose read fails is one row that says so.
The kinds come in this order.

1. **Approve**: the commerce actions in the ledger that wait for a review (the Home
   attention items with the status `awaiting_review`). The action opens the approval.
   Then the work that waits on another page, one row for each kind (see below): the
   steps of an agent, the permission requests, the cards of the person's chats and the
   emails to review. After them come **Answer**, the WhatsApp chats that wait for a
   person, and **Check**, the rows that wait in the journal of the books.
2. **Bake**: each fresh product below its stock level, from the Bakes read. A product
   with an open bake proposal shows its pieces and one action for a person who may decide.
   The action approves the proposal, as **Approve bake** does on the Bakes page. It reads
   **Start** where the kitchen is in approval mode, and **Approve** in shadow mode, where
   the oven gets nothing. Each other person, and a proposal with no oven, gets **Open**,
   which opens Bakes. An approved proposal shows the mode and the state of its run, in the
   words of the Bakes page. A product of a robot kitchen that is below its level with no
   active proposal, or a product with no count, shows no number and **Open**. A product
   that a person bakes by hand shows the number of the Platform and **Bake**, which opens
   Bakes: Today records no bake. A product whose counted stock is at its level has no row.
3. **Order**: the ingredients and supplies that are low or out, by the rule of the stock
   pages. One item is a row with the quantity that fills its stock to its target, in the
   unit of the item. More items are one row with their number and their names. A row
   of one item opens that item on Stock levels, and the row of more items opens Stock
   levels with only these items (`?filter=reorder`): Purchasing is the next tab, and a
   shop with no purchasing has only its setup there. Products that are low or out are one
   last row, which opens Products with only these products.
4. **Pack**: one row with the number of the customer orders that are not fulfilled and
   not cancelled. Its note names the parcel with the first ship day, or the order that
   waited longest if it was placed before that day, and says how many of the orders are
   gifts. The note of one gift order has its gift line. With one order the row
   opens that order, and with more it opens Orders. Today reads one page of 50 orders and
   sorts it by the placed time. With more than 50
   open orders, the row says "More than 50".
5. **Problem**: the other attention items (`blocked`, `failed` and `uncertain`), then the
   blockers from the lifecycle, the readiness check and the action ledger, then one row
   for payment failures and one for delayed shipments when the count is above zero. The
   payment count is the declined attempts of the browser's day, from the read of the
   Payments page (`…/commerce/failed-payments`), because a declined Kiji Checkout
   payment makes no `payment` record (Plan 98). A viewer, who may not read payments, gets
   no payment row. When a count could not be read, one row with no action says so: a
   failed read does not look like a day with no problem. Then one row for the devices
   and gateways that need attention. The last row is for the owner and
   an admin: the Kiji AI balance is low or used up (BIL-01). It opens Billing.

**The work on other pages** comes from `needs_me.read` (FND-12), the read that Sous Chef
answers "what needs me" from, so Today and the agent name the same work
(`pages/home-waiting.ts`). Today reads it through the read gate, again each minute while
the page is on screen. It takes seven kinds from the answer, because its other blocks
read the other kinds with more detail.

| Kind of the read     | Row                                  | Kind of the row | Opens   |
| -------------------- | ------------------------------------ | --------------- | ------- |
| `held_step`          | Agent steps to allow or deny         | Approve         | Access  |
| `permission_request` | Permission requests to allow or deny | Approve         | Access  |
| `card_draft`         | Cards to confirm in your chats       | Approve         | Chat    |
| `email_reply`        | Emails to review before they go out  | Approve         | Inbox   |
| `whatsapp_chat`      | WhatsApp chats that wait for you     | Answer          | Inbox   |
| `books_draft`        | Entries of the books to check        | Check           | Books   |
| `device_fault`       | Devices that need attention          | Problem         | Devices |

A row has the number of its records and **Open**, which opens the page that the read
names. A number ends in "+" when the store holds more than the read looked at
(`atLeast`). The read gives a person only the kinds of that person's own pages. A row
that the role may only read says that another person must do it; the permission requests
of a member who cannot decide read "Your permission requests". When the read fails, one
row says that the work on other pages could not be read. When the store of a kind did
not answer (`notRead`), one Problem row with no action names the kinds that could not be
checked.

**The board** is one card for each part of the business (`ChartCard`,
`foundation/ui/charts.tsx`). Each card says its facts in one line of words, at the size
of the text, and draws them below. No fact is only in a chart. A card with nothing to
show keeps the shape of its chart, and its line says why it is empty: Sales today draws
the hours from 7:00 to 21:00 with a flat line up to now, On the counter draws six rings
with no product, What sold today draws tiles with no words, and Busy hours draws the
hours from 8:00 to 19:00 with no order in them.

| Card            | What it shows                                                                                                                                                                                                                                                                | Read                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Sales today     | The sales of the day as they add up (`PaceChart`), against the same weekday of the week before: green where today is ahead, red where it is behind, and a dashed line to the end of the day at the pace of now. A sale is an order that is not cancelled, at its placed time | `GET …/commerce/sales-timeline`: today again each 5 minutes, the 4 weeks before one time    |
| On the counter  | Each product with a stock level: its photo in a `Ring` that fills with the counter stock against the level, with "Bake N", "Baking", "No bake yet", "Full" or "Good". Eight products at most; the line links to Bakes for the others                                         | The Bakes read of the Bake rows                                                             |
| Stock to watch  | The five ingredients and supplies with the least stock, each as a `LevelBar` of what is left against the target, with a mark at the reorder point                                                                                                                            | The inventory read of the Order rows                                                        |
| Money           | The margin of the plan of Costs & margins, as the parts of the planned sales of a day (`ShareBar`): ingredients, packaging, waste, fees and tax, margin. Then the payouts of Square that arrive today and in the six days after (`DayBars`)                                  | `GET …/commerce/costs` and `GET …/commerce/bank-payouts`, one time when Today opens         |
| What sold today | The pieces that the shop sold today, as one tile for each product with the size of its pieces (`MixChart`), from the lines of the orders that are not cancelled. The eleven products with the most pieces have a tile, and the others share one                              | `GET …/commerce/order-times` for today, again each 5 minutes; the 200 newest orders at most |
| Busy hours      | The orders of each hour of each weekday, on average over the four weeks before today (`HeatGrid`). A darker cell has more orders, and a frame marks the hour of now                                                                                                          | The 4 weeks of the sales timeline of the sales card                                         |

Below the board, the **source line** shows the state and time of the approval workflow
and the readiness check, when one of them is not current.

`GET /v1/control/organisations/:id/home` builds the attention items, the blockers and the
source line on the server, and a viewer may read it. Kitchen owns the Bake rows and the
counter card (`areas/kitchen/ui/features/bakes/today-bakes.tsx`), and commerce owns the
Order rows and the stock card (`today-stock.tsx`), the Pack row (`today-orders.tsx`), the
sales card (`today-sales.tsx`) and the money card (`today-money.tsx`) in
`areas/commerce/ui/features/commerce/`. Each of these files also owns the tile of its
read, and Café owns the Kitchen orders tile
(`areas/cafe/ui/features/order-queue/today-kitchen.tsx`). The page table loads the blocks,
and `pages.tsx` gives them to the page with the addresses that they open. A frame around
the page holds the reads that two blocks share (`TodayBakeBoard`, `TodayInventory`,
`TodayOpenOrders`, `TodaySalesRead`). The sales card and the busy hours are in
`today-sales.tsx`, and the product mix is in `today-mix.tsx`. The Home view, the payment
and shipment counts, the Bakes, the inventory and the open orders read again each 60
seconds while the page is on screen. The Home view also reads again when a person decides
an action in the section below. When a later Home view names other work of the ledger, the
section reads again, so that the row and the section show the same work. A block whose
read fails says that it could not be read, and the other blocks stay. A closed page reads
nothing. No read of Today writes a record in the Platform; the bank payouts read keeps a
payout in the commerce engine only when the provider changed it.

`GET …/commerce/sales-timeline?from=&to=` gives what the shop sold for each half hour of
a window of 32 days at most: the orders, the online, marketplace and agent orders, and the
sum of their totals, with `timeZone`, the zone of the shop hours (null when the shop has
no hours). The counter orders are the rest (`ordersByChannel`), by the one channel rule of
the day close (Plan 110 phase 2). It holds no order and no buyer, an operator may read it,
and a viewer may not (COM-04).

Sales today and Busy hours count the shop's day: it starts at midnight in the shop's zone,
as the day close and the books count it, and the times, weekdays and hours of both cards
are on that clock. The first read of today takes the browser's day; when its answer names
another zone, the day moves to that zone and the read runs again, and the read of the 4
weeks before waits until the day is known. A page that stays open past midnight moves to
the new day in the next minute, and each read of the day runs again. So a shop in another
zone than the browser costs one more read of today. Sales today names the orders of each
channel when an order is not at the counter, and the marketplace and agent orders only
when there are some. The Organisations page reads the same day for the line of each shop.
The product mix and the Money card read when that day is known: the mix counts the orders
from the shop's midnight, and the Money card names the payout days on the shop's calendar.
The Orders page names the channel of each order, a marketplace or an agent order apart
from the counter, and its key shows the marketplace and the agent only when an order of
the period came from one.

The chat agent reads the same records: `bake_read`, `commerce_merchant_report`
(`open_orders`, `low_stock_exposure`, `payment_failures`), `costs_read`, `sales_read`,
`bank_payouts_read` (COM-04), `shop_day_read`, `bake_plan_read` and `roster_read`. The pieces of each product are in the orders that
`commerce_entity_context` reads.

| Lifecycle     | What Today shows                                                          |
| ------------- | ------------------------------------------------------------------------- |
| `configuring` | The setup surface of Integrations, then Problems when an action waits     |
| `activating`  | The setup surface, Problems when it has a row, and the source line        |
| `active`      | The strip, To do (also when empty), the board, the source line, approvals |
| `archived`    | Problems when it has a row, the source line and approvals                 |

"Problems" for a workspace that is not active is the To do list with the Problem rows
only. "Approvals" is the section below the board. With a shipment to fix or an approval to
decide, its heading is **Approvals and activity** and it shows that work first. With no
such work, its heading is **Recent activity** and it shows the last six commerce actions
as quiet lines; a line opens the outcome. With no action in the ledger, the section is
absent. Its heading has the id `OPERATIONS_SECTION_ID` (`foundation/ui/route.ts`). A To do
link to it, such as **Review change**, **Review recovery** or **Open operations**, moves
the section into view and focuses its heading, also when the address with the hash opens
Today. While the workspace is `configuring` or `activating`, the section is absent, and
Today shows no link to it. The client can show a warning for a `delayed` source on an
active workspace. The server sends only `current` or `unavailable`, so this warning does
not appear. A person who comes back to Today sees the last answer and an updating notice
until the first read ends. A timed read shows no notice.

### Kitchen mode

Kitchen mode is the view of Today for a screen on a wall, for a person with dough on both
hands (Plan 220). **Kitchen mode** on Today opens it, and its address is the address of
Today with `?view=kitchen`. It is the tab `kitchen` of the page `overview`
(`PORTAL_PAGE_TABS`), so the agent sees it and can open it. It is a modal dialog that
fills the window (`KitchenMode`, `surfaces/portal/ui/features/kitchen-mode/`). The first
touch gives the full screen, the sound and a screen that does not sleep (`useWallScreen`
of `foundation/ui/wall-screen.ts`, which the kitchen order screen uses too).

Its unit is one decision, not a list. It has four screens.

- **Quiet.** With no decision, it says "Nothing needs you now." and shows the tiles of
  Today and the counter card. A tile opens no page there (`GlanceStrip` with
  `links={false}`), so a touch does not leave the screen. The top line names the day. The
  bar at the foot has the microphone button and the signed-in member. One line counts the
  work that waits on other pages, from `needs_me.read`: each kind but `operation` that the
  person may act on.
- **One decision.** An operation that waits for the person takes the screen, with one
  sound: the title, each fact as one line, and three buttons, **Change it**,
  **Don't change it** and **Later**. The decision that ends first shows first, and the top
  line says how many wait. A new decision takes no tap for 0.7 seconds, so a tap for the
  screen before it changes nothing. When the subject of the decision is a product of the
  shop (`byRecord` of the photo index), the screen shows its photo, also on the outcome.
  When the product has a counter level, two live lines follow the facts: the pieces on the
  counter and the last sell-out of 7 days (`TodayBakeFacts`). They are not a part of the
  answer.
- **The outcome.** After an allow, the screen says the sentence of the outcome, with the
  member and the time. The next decision follows after a tap or after 8 seconds. When the
  change has an undo (FND-12), **Undo** stands beside that button, and the screen stays for
  20 seconds. **Undo** takes no tap for 0.7 seconds. Then the screen says what stands now
  and who took the change back. After
  **Don't change it** or **Later**, the next decision shows at once.
- **A spoken question.** The screen shows what voice control heard and the first two
  sentences of the answer, and no chat opens (VOX-01). **Stop** ends a turn that runs.
  **Done** goes back, and so does the screen after 20 seconds with no touch and no voice.
  A decision that arrives after the question covers the answer until the person answers
  it. A decision that waited before the question stays behind the answer.

Rules:

- **The bar.** A person holds the microphone button, speaks and releases. With voice off,
  the bar is on the quiet screen only, and a tap opens the voice dialog. Each step of
  kitchen mode has a tap, so it works with voice off. The bar also says why a command did
  not go.
- **A pad or a foot pedal** can answer the decision on the screen (`useAnswerPad`). A
  Bluetooth page turner sends the keys of a keyboard, so it needs no set-up in Pantry. The
  left key (left, up or page up) is **Change it**, and the right key (right, down or page
  down) is **Don't change it**. The first key after kitchen mode opens answers nothing:
  the two buttons then name their keys. A key that stays down answers one time. A key
  waits for the same 0.7 seconds as a tap. It answers level 2 at most, and it does not
  press **Later**, **Undo** or **Next decision**.
- **The phrase** of a decision of level 1 or 2 stands in the bar, under the buttons, while
  voice listens for English commands.
- **Kitchen mode loads when a person opens it.** The code of the chat is not a part of
  Today.
- **Later is local.** The screen keeps the decision aside in its memory, and a reload
  forgets that. The quiet screen then says how many wait for later, with a button that
  shows them again. A decision that ends is gone, as everywhere.
- **A wall decides level 2 at most.** A decision of level 3 or 4 shows its title, its
  facts and "Answer this on your own device.", with **Later** alone. When a member opens
  kitchen mode from Today, this is a rule of the view and not a boundary: the Portal of
  that member is one tap away. On a shared screen it is a boundary ("The shared kitchen
  screen" below).
- **Text that a person wrote does not show.** A fact that is marked `written` shows its
  label and "It is on your own screen.", because each person in the kitchen reads a wall.
  The name of a product of the shop is the exception: the counter card shows it already.
- **It stays current behind another tab.** It keeps the decisions signal socket and the
  timed reads of Today also while it is hidden, so that it sounds for a new decision.
- **Old numbers and failed reads say so**, as on Today.
- At 640 px and below, the buttons are one column, for a phone.

#### The shared kitchen screen

`/kitchen` is kitchen mode for a tablet on the wall that no person signs in on
(`KitchenScreenApp`, `surfaces/portal/ui/features/kitchen-screen/`). `bootstrap.tsx` opens
it in place of the Portal, so the tablet loads no sidebar, no chat and no other page. No
member signs in on it, because each person in the kitchen could then act as that member.

- **The pairing.** The tablet shows a code of six characters. An owner or an admin types
  it in **Settings › Kitchen screens** with a name, such as "Oven wall"
  (`kitchen_screen.pair`, `areas/kitchen/ui/features/kitchen-screens/`). The tablet then
  gets a session of its own (FND-06) and shows the shop with no reload. A code lasts
  10 minutes, and then the tablet shows a new one. When a person is signed in on the
  tablet, the page says that the pairing signs that person out there.
- **What it shows.** The queue, the counter and the stock, with no link, and the decisions
  that each person in the kitchen may answer (FND-12). The bar names the screen and no
  person. An outcome says "Approved on this screen at 10:42". One line counts the other
  decisions that wait for a person on their own device.
- **What it does not have.** No **Exit**, no Pack or Sales tile, no chat and no spoken
  question. A turn of Sous Chef acts for one person, with the reads of that person, and
  Pantry has no turn with fewer reads for a screen. The screen takes the short commands and
  the phrase of a decision.
- **Its language and its light or dark look** are those of the tablet.
- **Its end.** **Remove** in Settings ends the session. The tablet reads its session again
  when a read is refused, at each minute after that, and each 30 minutes. It then shows a
  code. A network that fails for a moment does not clear the screen.
- **A release.** One time an hour, while nothing waits, the tablet loads the new code when
  there is a release.
- A shared session that opens a Portal address goes to `/kitchen`.

### Bakes

The Bakes page of Kitchen has one view for each time, as underlined text tabs: **Today**,
**Tomorrow** and **Last 7 days**, and **Robot bakes** for a shop with robots. The open view
is state of the page, so the page has one address. A level is the count of pieces that the
shop wants on the counter; the page has no view of its own for the levels.

1. **Today** is the first view. It has one row for each product with a stock level, and the
   Platform gives the number to bake (`toBakePieces`). The detail of each row names the
   level. The name of a product opens its level in a side drawer, and **Add product**
   opens a new one; an admin edits there, and every other member reads. A level names a
   recipe workflow and a kitchen, or neither: then a person bakes the product by hand. A
   shop with no robot kitchen sees no such choice. A shop with no level sees one sentence
   on what a level is, and **Add product** for an admin. **Baked** records the planned count
   at once. The row then shows the count with − and +, and **Undo**. One correction goes
   out 1.5 seconds after the last press, or when the page hides. A row reads as baked only
   from a record that the Platform gave. A save that fails stays in its row as an alert
   with **Try again**, which sends the same record id and the same revision. A product at
   its level shows **Bake one tray**. For 60 seconds after a bake, the row of its product
   shows only the bake, because the counter stock follows the bake after a moment, and the
   Platform refuses a second record of the product, for example from another tablet. After
   that the bake is in the list **Baked today** with −, + and **Undo**, because a person
   counts a bake when it is cool. A count carries the revision that the person saw, so it
   never overwrites the count of another person. A product with an open or approved
   proposal links to it and takes no hand bake. The page sends no count while a write of
   the same record runs. Each press keeps the focus in its row or in the list. When a read
   fails, the view says how old its numbers are. A viewer sees the numbers and no control.
2. **Tomorrow** is the bake plan of the next sale day, and **Last 7 days** gives what the
   sell-outs and the waste cost, with **Close the day**. KIT-05 gives both.
3. **Robot bakes** holds the authority of each kitchen and the bake proposals. A shop with
   no active gateway, no kitchen with an authority and no proposal does not see it.

The sizes of Today are for a tablet on the counter: the name is 32 px, the number 44 px, the
detail 22 px and the button 96 px high. No number is larger than 44 px, and no weight is
above 500. The layout follows the width of the list (a container query), so the page
fits a landscape tablet, a portrait tablet and a phone of 390 px. The page reads again
each 30 seconds while it is on screen, and each 15 seconds on Robot bakes.

### Orders

Staff who work the orders (operator and above) see three views of Orders: **List**,
**Timeline** and **Needs review** (`orders/order-time-lanes.tsx`). Needs review
(`orders/needs-review.tsx`) is one work list of the payments that the provider took and
that placed no order, and of the open disputes of buyers (`GET …/commerce/needs-review`).
A dispute row opens its order. For an owner or admin, a payment row has **Resolve**: a
dialog asks what staff did (refunded in the provider's dashboard, or the order made by
hand) and sends it for approval. An operator sees the rows with no action.

The page of a Kiji Checkout order has a **Payment** section
(`entity-plane/order-payments.tsx`, `GET …/commerce/orders/:orderId/payments`, operator):
the method, the amount, the state, the money refunded and the KOMOJU refunds that staff
recorded. For a konbini, bank transfer or Pay-easy payment, an owner or admin has
**Record a refund made in KOMOJU**: a dialog with the amount and KOMOJU's refund id,
sent for approval. Both proposals use `POST …/commerce/actions` through the request
module of the Orders feature (`orders/requests.ts`), and each waits for an owner or admin
approval with a step-up (COM-04).

A gift order (COM-04) shows in three places. The list has one **Gift** column: the words of the noshi and the name ("御歳暮 ·
田中"), "Card message" or "Wrapping only"; the parts of a gift have no column of their own
(`entity-plane/entity-attribute-columns.tsx`). The order page has a **Gift** section
(`orders/order-contents.tsx`): the words of the noshi, with what they mean in the
English Portal, the name, where the noshi goes, and the card message with its line
breaks. Details leaves the gift out. The record gives the gift at once; the line for the
place of the noshi comes from the packing slip read, so only staff who work the orders
get it. The Order queue ticket has the gift line (CAFE-01).

For staff who work the orders, the page of a Kiji Checkout order starts with
**Products**: each line with its choices and its quantity, and for an order that is no
gift the unit price and the amount (`OrderContents`). Details, Gift, Payment and Activity
come after it. The lines come from the packing slip read, and the page and the slip draw
them with one table (`orders/order-lines.tsx`). If the read fails, the section says so
and has Try again; the other sections stay. An address with no record shows "Nothing to
show here" and the way back to the list.

**Packing slip** on the page of a Kiji Checkout order opens `W/orders/:id/packing-slip`
(`orders/packing-slip.tsx`, `GET …/commerce/orders/:orderId/packing-slip`, operator):
the paper that goes into the box. It shows the shop name, the number of the order, the
order date, the delivery date and time slot or the pickup time, and the lines with their
quantities. The number is the one on the buyer's order page (`code` of the read), under
the same name: "Pickup code" for a pickup and "Order number" for a parcel. The slip does
not show the identifier of the order record. The slip of an order that is no gift shows the unit price and the amount of
each line, and the subtotal, a discount, the shipping, the tax and the total. The slip
of a gift order shows no price and no total: the read gives none (`price` and `totals`
are null, COM-04). It shows the gift instructions for the packer instead, and the page
shows the card beside the slip. **Print** prints the slip on A4, and **Print card**
prints the buyer's message alone on a card of 100 mm × 148 mm. Both call
`window.print()`: the page marks the paper to print (`data-printed`), and the print
styles of `orders/packing-slip.css` leave only that paper on the page, with the named
pages `packing-slip` and `packing-slip-card`. The browser's own Print command prints the
slip. The page has its own tab title, "Packing slip" or 納品書.

### Shop location

The last card of the Hours & roster page is **Shop location** (店舗の場所): where a buyer
picks an order up. The Commerce area owns the card
(`areas/commerce/ui/features/shop-location/`), and `renderShopHours` of `pages.tsx` gives it
to the page of the Café area. It is on this page because an owner looks here for the facts
of the shop that buyers see, and each member can open the page.

- Each member reads the address, the position of the pin if the shop set one, and what
  buyers see: the address and a map on the order page of a pickup order, which the browser
  of the buyer loads from Google. **Check on Google Maps** is a plain link that opens in a
  new tab, so Google gets the address only when the person selects it.
- An admin opens the form in a `SideDrawer`, because the page has its own **Save** for the
  hours and the roster. The address has a count from 160 of its 200 characters. "The pin is
  in the wrong place?" opens **Latitude** and **Longitude**. A pasted "35.710063, 139.8107",
  as Google Maps copies a point, fills both fields.
- A refused value shows at its field, and the field gets the focus. When another person
  changed the location meanwhile, the form keeps the text of this person and shows the new
  location, with **Save my version** and **Use the new one**.
- **Remove the location…** asks in place. A workspace with no shop shows no card.

### Payment setup

- **KOMOJU on Integrations** (Plan 98). For a Kiji Checkout shop, an owner or admin
  opens the KOMOJU card (`payment-accounts/komoju-account.tsx`, given to the
  Integrations page as `komojuSetup`). A flat form takes the publishable
  key, the secret key, the webhook secret, the methods (a checkbox for each KOMOJU
  method) and the days to pay a voucher or a bank transfer (1 to 30, default 3). The card
  says that KOMOJU has no restricted key, so the secret key has full access to the KOMOJU
  account. `PUT …/commerce/payment-accounts/komoju` (admin, with CSRF) passes the keys to
  Commerce through `controlSecretMutation`, so the tab keeps no copy. Pantry stores, logs
  and answers no key. A connected account shows its mode, its methods, its days and the
  webhook URL to enter in KOMOJU's dashboard, with **Copy webhook URL** and **Replace
  keys** (the same form again). An operator and a viewer see a sentence, not the form.
- **Connected apps on Workspace settings.** The section allows the AI apps outside Pantry,
  shows the address of the shop and lists the connections (MCP-01). A member of each role
  reads it and ends their own connection. Only an owner or admin has the switch.
- **Payment methods on Checkout.** Section 4 of the profile editor
  (`checkout-profiles/payment-routes.tsx`) has a row for each method that an account
  takes: a checkbox turns the method on, and a `Select` names the account that takes it.
  The page offers only the bindings that take the method (Square: a card;
  KOMOJU: its methods), from `paymentBindings` of `GET …/commerce/checkout-profiles`
  (viewer). The editor writes only `method_routes`; a draft of the old `external_provider`
  kind opens with a route for each method of its binding. A row flags an account that
  takes no payment now. The review panel of a publication or an activation lists the
  routes with the same flags. Save needs one method on and no route to an account that
  does not take its method; publish and activate refuse a route to an account that takes
  no payment now (`checkout_payment_account_inactive`) or that does not take the method
  (`checkout_payment_route_invalid`), with a `detail` that names the method and the
  account.

### Appearance and preferences

- A person chooses the mode (`system`, `light` or `dark`) and the palette
  (`slate-coral`, shown as Slate, `espresso` or `paper`). The default is `system` and
  `paper`.
- Preferences belong to the person and follow the person to another browser. The areas
  are `appearance`, `chat`, `kitchen` (the Kitchen scene), `language` and `recipes`
  (the "Costs" or "With method" view of the Recipes page).
- Kitchen pages can have their own light or dark mode. The palette stays the account
  palette.
- A script in `apps/portal/index.html` sets the theme before the first paint, from the
  local copy, on `/`, `/sign-in` and the `/portal` addresses: each address where the
  Portal shows the Organisation list or a workspace.
- If a save fails, the choice stays for the session, and the Portal says that it did
  not sync. After a revision conflict, the Portal applies the edit again one time.
- The agent changes them for the person who asks with the operation `preferences.set`
  (FND-12). After the change, the signal `preferences_changed` goes to the open pages of
  that person, and each page reads its preferences again. The account menu saves through
  its own route, because it works before the person chooses an Organisation.

### Languages

- The Portal speaks English and Japanese. It uses no i18n library, because a typed
  catalogue checks more and adds no bytes. No native speaker has reviewed the Japanese.
  A person chooses in the account menu: English and 日本語, each name in its own script
  and with its own `lang`. The preference area `language` keeps the choice
  (`set_language`); the default is English.
- `UserPreferencesProvider` gives the language to `LanguageScope`, which sets
  `<html lang>` and the language of the formatters. The device keeps the last language
  (`pantry:portal-language`), so the frame of the account load and the startup script of
  `apps/portal/index.html` use it before the account's choice loads.
- A second page of one record, such as the packing slip of an order, is a
  `ResourceView` of `foundation/ui/route.ts`. Its Japanese name is in
  `JAPANESE_RESOURCE_VIEWS` of `page-names.ts`, and a view without one stops the build.
- Each page of the Portal has its text in both languages: the shell, the page bodies,
  their dialogs, drawers and toasts, the chat panel, the sign-in and the error pages.
  Data (product names, people, server errors, agent answers) stays as it is.
- A fixed sentence that the server words has its Japanese in a list of
  `defineServerTexts` in `packages/control-api/src/texts/`: Today, the chat (notes,
  failures, refusals, tool steps, model descriptions), the capability names, Access, the
  Orders refusals, Bakes, the device activity, the Kitchen scenarios, the Inbox reply
  sources and the Activity titles of Brain. The server sends the English sentence and
  marks it with `.text`, whose type refuses a sentence without Japanese; the Portal
  shows `.in(language, text)`. The control error codes have their sentence in both
  languages (`CONTROL_ERROR_TEXTS`). Other text that the server words stays English.
  A post that the server starts in a Slack channel is also English, because a channel has
  several readers.
- A function or a prop that words text for a person takes the language as a required
  parameter: a contract file takes it from its caller, and an agent-only caller
  passes `"en"`.
- Sous Chef answers a person in their language. A turn of the Portal chat
  and a turn of a Slack message read the `language` preference of the person
  (`readPersonLanguage`: one read of global D1, no write) and add one line to the turn's
  text (`answerLanguageInstruction` in `foundation/conversation/messages/`). English adds
  no line, so the turn of a person who chose nothing does not change. The line is not
  part of the system prompt: a Slack thread has several authors, and a Session keeps the
  instructions that it started with. `e2e/sous-chef-language.test.ts` proves both.
- The page search finds a page by its name in either language.
- Dates, numbers and yen use `Intl` with `ja-JP` for Japanese. Japanese uses Inter for
  Latin letters and figures and a Japanese system font for the rest
  (`packages/frontend-theme.css`).
- The shop pages use the same module (`@kiji-kinetics/std/language`); a buyer's choice
  stays in the browser.
- `language-journey.js` (`pnpm frontend:journeys --languages`) proves the choice, the
  reload, a phone, 320 px and the way back to English, with screenshots in
  `output/portal-japanese/`. `language-sweep.js` (`--language-sweep`) lists the English
  that each demo page still shows in Japanese (`output/portal-japanese/sweep.json`): a
  measure for a person, not a check.
- `server-text-journey.js` and `server-text-preview-journey.js` (also in `--languages`)
  prove the sentences that the server words: on the Portal fixture and the dev previews, a
  sentence of Today, a control error, a capability name, a failed chat turn, a bake
  refusal and a device's activity show in Japanese for 日本語 and unchanged for English.
- `pnpm lint:portal-text` (`scripts/check-portal-text.mjs`) parses each Portal `.tsx` file
  and counts the English text that a component writes itself, outside a catalogue: JSX
  text, and a string in an attribute that a person reads or hears. The ratchet
  `scripts/portal-text-ratchet.json` holds the count of each file: names, the legal pages
  and the physics evidence of the Simulator. A count may only fall, and a new file starts
  at zero. The check does not see a string from a variable or from the server.

### Page states and feedback

- `PortalState` in `portal-types.ts` is the state of the app: `loading`, `signed_out`,
  `load_failed`, `route_not_found`, `organisation_list` or `workspace_detail`.
- `PageContent<T>` in `page-content.ts` is the state of a page. Its kinds are `loading`,
  `ready`, `empty`, `failed` and `unauthorized`. `ready` has freshness and an updating
  flag, and `failed` has a recovery action.
- `page-heading-actions.tsx` holds the place for the page actions in the heading row.
- `page-components.tsx` holds `PageHeader`, `PageSkeleton`, `EmptyState`,
  `RecoverableError`, `Notice`, `TechnicalDetails`, `StatusChip`, `WorkQueue` and
  `ProviderTile`.
- A failed page read shows a message and a retry beside the part that failed. A failed
  preference read or save shows a toast with **Retry** at the top center. That toast
  stays until the person closes it or the preference syncs. Other toasts give a short
  result, and a failed commerce action also uses one.
- IDs, provider references and receipts go under a disclosure.
- A two-step button (`ConfirmButton`) asks again and returns to its first state after
  5 s. An archive needs the typed Organisation name (`ArchiveConfirm`).
- After `configuration_conflict`, the Portal reads the workspace again and says that
  another session changed it.
- After a release, a tab still runs the old code. When a page fails in that tab, the
  tab reads the release that the server serves and reloads into it. It reloads one time
  for each pair of its release and the server's release (`stale-release.ts`). The error
  page shows only when a reload cannot repair the page.
- A review of a page checks its populated, empty, loading, failed and restricted states
  where they exist. It also checks the keyboard, a narrow width, the dark theme and
  reduced motion.

### Design system

`packages/frontend-theme.css` is the entry point of the tokens. The Portal and the
storefront both import it. `docs/style-guide.md` gives the full colour, type and motion
guidance.

| Token family | Values                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Theme        | `data-pantry-theme` selects the palette, `data-portal-theme` the light or dark appearance                                |
| Theme files  | `slate-coral.css`, `espresso.css`, `paper.css` and `sageberry.css` in `packages/frontend-themes/`                        |
| Radius       | `--pantry-radius-control` 10px, `-notice` 12px, `-card` 16px, `-panel` 20px, `-pill` 9999px                              |
| Spacing      | `--pantry-space-{1,2,3,4,6,8,12}`: 4, 8, 12, 16, 24, 32 and 48 px                                                        |
| Text         | `--pantry-text-caption` 12px, `-label` 14px, `-body` 16px, `-heading` 24px, `-title` 36 to 44px                          |
| Motion       | `--pantry-motion-fast` 150 ms; springs `quick` 210 ms, `smooth` 340 ms, `glide` 390 ms. Reduced motion sets each to 0 ms |

`docs/style-guide.md` sets these rules for design work. No lint enforces them:

- Components use semantic `--pantry-*` roles. A raw shade belongs only in a theme file.
- Coral marks selection, links, focus and small accents. Coral never means an error.
- A status always has a label or an icon. Colour alone never carries the meaning.
- Text uses sentence case, with no exclamation marks and no raw `snake_case` code.

Each field and each button has a minimum height of 44 px, the size of a touch target
(`styles-shell.css`). A checkbox or a radio keeps its own width in every label layout
(`styles-base.css`): without that rule, a label as a grid or a column stretched the box to a
44 px square. A page that wants a larger box sets its size.

The shell changes between the rail and the drawer at 1160 px. `styles.css` has
`max-width` breakpoints at 360, 420, 520, 560, 680, 720, 760, 900, 1100 and 1160 px. The
most used are 560 and 680 px. Today is at most 984 px wide, and Integrations 1040 px.

### Demo

`/demo` opens the real Portal on an example shop, for a presentation. It needs no
sign-in. The tab answers each request itself: no request to `/v1` and no live socket
leaves it. Only the preferences are saved, in the tab's storage, so a theme or a
language stays after a reload. The example shop starts in the demo person's language;
a language change loads the tab again, so that each record has one language. A sale, a bake or a hand-over changes the shop of the
tab until the page loads again. The clock starts at 14:20 of the day. No label marks the
demo. Two of its open orders are gifts: one with a noshi, a name and a card, and one
with a card only. The chat answers from the shop, and no model runs. A link to a page
below `/portal/demo-patisserie` starts the demo too, and no organisation gets that
handle. `/demo/exit` ends it.
The code is `apps/portal/src/demo/`, a chunk that only a demo loads. Its README gives
the rules.

## Contracts

### Component and data rules

These rules come from `AGENTS.md`. [The UI
README](../../../../foundation/ui/README.md) stays beside the components and
describes each one.

| Rule                                                                                                                                                                                                                        | Where                                                                        | Lint                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------- |
| Behaviour comes from Base UI (`@base-ui/react`), and style from plain CSS with Portal tokens. Do not add shadcn/ui, Tailwind or a second component library                                                                  | `foundation/ui/`                                                             | None                        |
| Import a prebuilt component from `foundation/ui`. Build a new one there, with its own CSS file                                                                                                                              | `ui/index.ts`                                                                | None                        |
| Each dropdown is the one `Select`, and `Select.Root` has `items`. No native `<select>`, no `<option>` outside a `<datalist>`, no direct `@base-ui/react/select` import, no page CSS for a `select` element or for the caret | `ui/select.tsx`, `ui/select.css`                                             | `pnpm lint:portal-select`   |
| A new button with a label is `Button`, with `primary`, `secondary`, `danger` or `link`                                                                                                                                      | `ui/button.tsx`                                                              | None                        |
| A new drawer is `SideDrawer`, and a new modal is `CenterDialog`. The style guide says which one a task gets. Do not add Vaul or another drawer library                                                                      | `ui/side-drawer.tsx`                                                         | None                        |
| A feature reads with `controlRead` and changes with `controlMutation`. No new raw `fetch`                                                                                                                                   | `control-client.ts`                                                          | `pnpm lint:portal-fetch`    |
| A component reads with `useLatestRead` and changes with `useMutation`. The request is a function in the request module of its feature                                                                                       | `ui/use-latest-read.ts`, `ui/use-mutation.ts`, `features/<area>/requests.ts` | `pnpm lint:portal-requests` |
| A source file or style sheet over 3,000 lines may not grow                                                                                                                                                                  | `scripts/check-file-size-ratchet.mjs`                                        | `pnpm lint:file-size`       |
| An import goes only down the layers                                                                                                                                                                                         | `scripts/layers.json`                                                        | `pnpm lint:layers`          |

When a file loses a counted call, run the script of its ratchet with `--update`:
`scripts/check-portal-fetch-ratchet.mjs` or `scripts/check-portal-requests-ratchet.mjs`.
`pnpm lint:source` runs all of these lints.

### The control client

`foundation/control/portal/control-client.ts` is the one client of the control API.

| Function                                        | Use                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `controlRead`                                   | A JSON read. A read without an `AbortSignal` is shared with callers of the same path             |
| `controlReadIfChanged`                          | A read with `if-none-match`, which can answer `unchanged`                                        |
| `controlMutation`, `controlUpload`              | A JSON write with CSRF, idempotency and an optional configuration version, and a multipart write |
| `controlWrite`, `controlSecretMutation`         | A write with a fresh key and no stored copy of the body. The second carries a secret             |
| `controlSend`, `controlSignal`, `controlStream` | A raw body, a POST that changes no record, and an NDJSON stream                                  |

- `controlMutation`, `controlUpload`, `controlWrite` and `controlSecretMutation` send
  the `pantry_csrf` cookie value as `x-pantry-csrf`, and an `idempotency-key`. A
  versioned write also sends `x-pantry-configuration-version`.
- `controlSend` and `controlSignal` send no `idempotency-key`. They send `x-pantry-csrf`
  only when the cookie exists.
- `controlMutation` keeps its key in `sessionStorage` (`pantry:mutation:<intent>`) until
  the request succeeds. A retry of the same body reuses the key.
- `controlMutation`, `controlUpload`, `controlWrite` and `controlSecretMutation` forget
  each shared read when the write starts and when it ends. The last two are
  `controlMutation` with a fresh key.
- `forgetControlReads` clears each kept response. The Portal calls it on a missing
  session, a retry, account setup, a sign-out in this tab and two Costs paths.
- `useLatestRead` drops an answer that arrives out of order. `useMutation` runs one
  write for each key and gives each attempt its own idempotency key.
- `MutationLedger` (`mutation-state.ts`) tracks the Organisation settings writes in the
  state of `ControlPortalApp`. It refuses a second write in the same scope.

`early-reads.ts` starts the session read, the shell reads and the first reads of Today,
Integrations and the Brain pages while the Portal code loads. It uses an Organisation id
that this browser kept. The server authorizes each read as usual.

### Routes

| Route                                      | Role                 | Purpose                                                            |
| ------------------------------------------ | -------------------- | ------------------------------------------------------------------ |
| `GET /v1/control/session`                  | Signed in            | The person, the memberships and the support role                   |
| `GET /v1/control/organisations/:id/home`   | Viewer               | The Home view                                                      |
| `GET /v1/control/user/preferences/:area`   | Signed in            | One preference document. The first read stores the defaults        |
| `PATCH /v1/control/user/preferences/:area` | Signed in, with CSRF | One edit. Needs `expectedUserId`, `expectedRevision` and `command` |

A `PATCH` answers `409` with the current document on a revision conflict, and `409`
`preferences_user_changed` when another person holds the session. An edit that changes
no value writes nothing. An unknown area answers `404`.

### Records

- Global D1 `user_preferences`
  (`workers/platform/migrations-global/0001_current_schema.sql`) has `user_id`, `area`,
  `schema_version`, `revision`, `values_json` and `updated_at`, with the key
  `(user_id, area)`. `scripts/layers.json` gives it to `areas/organisation`.
- `packages/control-api/src/user-preferences.ts` holds the preference contract.
  `packages/control-api/src/portal/home.ts` parses the view `pantry.home.v1`.
  The Portal adds no Actor SQLite table.

| Browser key                                         | Store            | Holds                                      |
| --------------------------------------------------- | ---------------- | ------------------------------------------ |
| `pantry:sidebar-expanded`                           | `localStorage`   | The rail choice                            |
| `pantry:portal-appearance`, `pantry:portal-palette` | `localStorage`   | The first-paint copy of the appearance     |
| `pantry:preferences:<userId>:<area>`                | `localStorage`   | The last accepted preference document      |
| `pantry:portal-language`                            | `localStorage`   | The device's last language, if not English |
| `pantry:demo:preferences:<area>`                    | `localStorage`   | The preferences of the demo person         |
| `pantry:organisation-id:<handle>`                   | `localStorage`   | The id for early reads                     |
| `pantry.portal.last-used-workspace:<handle>`        | `localStorage`   | The last workspace                         |
| `pantry:mutation:<intent>`                          | `sessionStorage` | A write key and its fingerprint            |
| `pantry:stale-release-reload`                       | `sessionStorage` | The two releases of the last reload        |

### Main files

| File                                                                                         | Owns                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `foundation/ui/route.ts`, `surfaces/portal/ui/pages.tsx`                                     | The page list, the address parser and the render function of each page          |
| `surfaces/portal/ui/portal.tsx`                                                              | The router and the `ControlPortalApp` state                                     |
| `surfaces/portal/ui/shell.tsx`, `foundation/ui/console-sidebar.tsx`                          | `PortalFrame`, `WorkspaceLayout`, the sidebar foot, the rail and the drawer     |
| `surfaces/portal/ui/workspace-navigation.tsx`, `foundation/ui/page-tabs.tsx`                 | The sidebar links of the entries, the page tabs and the head of a page          |
| `surfaces/portal/ui/workspace-search.tsx`                                                    | The page search: its button, its shortcut and its dialog                        |
| `foundation/ui/workspace-switcher.tsx`                                                       | The Organisation and workspace switcher                                         |
| `surfaces/portal/ui/account-menu.tsx`                                                        | The account menu: the avatar with the usage ring and its menu                   |
| `surfaces/portal/ui/portal-shell.tsx`                                                        | Sign-in, loading, failure and not-found views                                   |
| `surfaces/portal/ui/pages/home.tsx`, `areas/organisation/server/control/routes/workspace.ts` | The Today page and its server view                                              |
| `surfaces/portal/ui/features/kitchen-mode/`, `foundation/ui/wall-screen.ts`                  | Kitchen mode, and what a screen on a wall needs from its tablet                 |
| `surfaces/portal/ui/features/operation-decisions/`                                           | The card of an operation, its answer, and the decisions that wait, kept current |
| `foundation/ui/preferences/`                                                                 | The preference owner, the appearance control and the language choice            |
| `packages/std/src/language.ts`, `foundation/ui/language.tsx`, `foundation/ui/page-names.ts`  | The languages, the message format, `LanguageScope` and the Japanese page names  |
| `surfaces/portal/ui/styles.css`, `packages/frontend-theme.css`                               | The Portal styles and the shared tokens                                         |

In `scripts/layers.json`, `portal.tsx`, `shell.tsx`, `portal-shell.tsx` and the chat are
`surfaces/portal`. `console-sidebar.tsx`, `console-tools.tsx`, `route.ts`,
`foundation/ui/` and `foundation/ui/preferences/` are `foundation/ui`, with
`workspace-switcher.tsx`, a control of the sidebar. The feature folders of a product area
are in `areas/<area>/ui/features/`.

## Rules and limits

### Permissions

The navigation does not hide a page by role. A page disables or removes a control by
role, and the server checks each request.

| Action                                                                                          | Viewer | Operator | Admin | Owner |
| ----------------------------------------------------------------------------------------------- | ------ | -------- | ----- | ----- |
| Use Ask on Register, Order queue and Production requests                                        | No     | Yes      | Yes   | Yes   |
| Open a page, read Today, change own preferences                                                 | Yes    | Yes      | Yes   | Yes   |
| Edit recipes and costs, receive stock, operate production requests (`canOperateCommerce`)       | No     | Yes      | Yes   | Yes   |
| Manage settings and integrations, decide a commerce action (`canManageOrganisation`)            | No     | No       | Yes   | Yes   |
| Connect the ChatGPT account, use the owner controls of Jev and Billing, offer a price allowance | No     | No       | No    | Yes   |

An agent does not use the shell. It acts through its tools and page commands, with the
role checks, approvals and receipts of the person who asked (FND-09).

### Time and size limits

| Limit                                  | Value                        | Constant                                               |
| -------------------------------------- | ---------------------------- | ------------------------------------------------------ |
| Needs attention items                  | 5                            | `HOME_ATTENTION_LIMIT`                                 |
| Blockers on Today                      | 8                            | `HOME_BLOCKER_LIMIT`                                   |
| One preference document                | 8,192 bytes                  | `MAX_PREFERENCE_BYTES`                                 |
| Docked chat width                      | At least 340 px, default 600 | `isDockedChatWidth`, `DEFAULT_CHAT_PREFERENCES`        |
| Full-screen chat sidebar               | 200 to 500 px, default 360   | `isFullscreenSidebarWidth`, `DEFAULT_CHAT_PREFERENCES` |
| Two-step confirmation                  | 5 s                          | No name; `requestSettingsConfirm`                      |
| Usage ring read                        | 60 s                         | No name; `watchCodexUsage`                             |
| An early read waits for its page       | 10 s                         | `EARLY_READ_LIFETIME_MS`                               |
| A taken early read serves other mounts | 2 s                          | `SHARED_MOUNT_MS`                                      |
| A read that the shell offers to a page | 5 s                          | `OFFERED_READ_LIFETIME_MS`                             |
| Last responses kept in the tab         | 64 paths                     | `LAST_READ_LIMIT`                                      |

### Information flow and secrets

- The browser shows what the server view gives. It does not work out a lifecycle or a
  provider outcome.
- A kept response is for display while the page reads again. The server authorizes each
  new read.
- `controlWrite` and `controlSecretMutation` keep no copy of the body in the tab.

### Out of scope and neighbours

The Portal owns no domain lifecycle and no provider effect.

| Neighbour                              | Owns                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| FND-03, FND-06, FND-07                 | The chat conversation; sign-in, roles and approvals; information-flow labels |
| FND-09, FND-10, FND-11                 | Agent tools and screen context; shared drafts; the contract packages         |
| ORG-01, ORG-02, BIL-01, INT-01         | Onboarding, members and lifecycle; Jev; billing; connectors                  |
| COM-01 to COM-05                       | The Commerce pages and their records                                         |
| CAFE-01, KIT-01 to KIT-05              | Menus, boards, the order queue and the Register; the Kitchen pages           |
| INB-01, BRN-01, DEV-01, VOX-01, ENG-02 | The Inbox, Brain, Devices, voice control and repository lints                |

The buyer storefront in `apps/storefront` is a separate app, with `CartDrawer` as its
drawer. It shares the theme tokens.

## Open work

- Plan 21 defers configurable dashboards and analytics, native apps, role-specific route
  trees, end-user layout changes, and navigation entries for scheduling, returns and
  export.
- 44 component files still make 96 direct control calls, under the requests ratchet.
- 1,187 raw `<button>` elements remain outside `dev/`. New code uses `Button`.
- The Device drawer (a raw `<dialog>`), the board element drawer (an `<aside>`) and the
  navigation drawer of the shell (`ConsoleSidebar`) do not use `SideDrawer`.
- If another tab replaces the session, `load()` takes the new identity and does not
  call `forgetControlReads`. The tab keeps the responses of the old person.
- The Organisation settings keep `MutationLedger` and do not use `useMutation`.
- Nine browser `confirm` calls remain in five files, against the style guide.
- 205 CSS rules in 53 files outside `dev/` have a font weight above the limit of 500.
- 309 lines in 37 Portal CSS files outside `dev/` hold a hex colour, against the rule
  for raw shades.
- The server sends an empty `today` list. Today items have no assignee.
- Today has no day close: no count of the unsold pieces and no staff hours.
- A Pack and ship row shows no order lines and no pickup or ship time: the order list
  holds neither.

## Sources

- Plan 21,
  the Portal UI inventory and
  [the style guide](../../../style-guide.md). Where they differ from the code, this spec
  follows the code.
- Evidence in the archive:
  [Plan 21 browser acceptance](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-21-browser-acceptance-2026-08-11.md),
  [decision and connection review](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-state-review.md),
  [configuration and approval review](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-configuration-review.md),
  [remaining-state ledger](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-state-closure.md),
  [transaction and product-draft review](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-transaction-review.md),
  [purchasing, goal and member-action review](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-purchasing-goal-review.md),
  [Chat decisions and shipment review](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-chat-decisions-review.md),
  [navigation, questions and table review](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-navigation-review.md),
  [file access and Inbox detail review](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/portal-ui-file-access-review.md).
- E2E journeys in `workers/platform/tests/e2e/`: `user-preferences.test.ts`,
  `portal-chat-approval-wait.test.ts`, `portal-chat-finalization.test.ts`,
  `portal-order-cancel.test.ts` and `portal-supplier-payout-read.test.ts`.
- Browser journeys in `scripts/` (`pnpm frontend:journeys --portal` runs the first
  six on the Portal alone): `frontend-foundation/demo-journey.js`,
  `frontend-foundation/language-journey.js`,
  `frontend-foundation/portal-journey.js`,
  `frontend-foundation/portal-navigation-journey.js`,
  `frontend-foundation/portal-pages-journey.js`, `frontend-foundation/portal-ui-journey.js`,
  `frontend-foundation/portal-account-setup-journey.mjs`,
  `frontend-foundation/portal-menu-journey.mjs`,
  `frontend-foundation/chat-trace-journey.js`, `frontend-foundation/trace-journey.js`
  and `permission-toasts/browser-permission-toasts.js`.
  `frontend-foundation/packing-slip-journey.js` (`pnpm frontend:journeys --packing-slip`,
  and a part of `--portal`) follows a gift order of the demo from the ticket to the
  order page, and prints the packing slip and the card to PDF files in `output/plan-190/`:
  the slip of the gift has no price, the card is one page of 100 mm × 148 mm, and the
  slip of another order has its total.
