# CAFE-01 — Menus, boards and the order queue

Café in Kiji Pantry gives a shop one live menu on every screen in the shop and on the
QR order page. People and Sous Chef agents edit one shared menu draft and its menu
boards together, in Plan 40C rooms of the Organisation Actor. A person publishes a board
as an immutable release, and a paired TV or tablet plays the newest release at `/tv`. The
screen reads live facts from Kiji Checkout on top of the release: prices, deals,
photos, sold-out marks and the pickup codes. A board never holds a price. A price or a
deal is a governed commerce action that an owner or an admin approves. Staff move QR
orders through the order queue and mark items "sold out today" on one Portal page.

## What it does

### The menu draft and its publication

- The menu draft is one shared document for each Organisation: a title, sections and
  items. Each item names a product, with a display name, a description and a placement.
  A new draft has one section, "Menu".
- Options: the draft also holds at most 20 option groups. A group has a name,
  a minimum (0, or 1 when it is required), a maximum (1 to 12) and at most 12 options;
  an option has a name and a price change from 0 to 1,000,000 in the minor unit of the
  shop's currency. An item links at most 4 groups, in order (`optionGroupIds`). The names
  have translations. The menu map gets `optionsInDraft` the first time the draft
  holds options; a read gives the groups and the links only then. The Menu items sheet
  lists the groups and their options in one flat list after the sections, and each item
  row has one **Options** field.
- The stock effect of an option: an option's `stock` holds at most 8
  changes `{ kind: "add" | "reduce", inventoryItemId, quantity: { amount, scale, unit } }`
  in Commerce's shape, one of each kind for an item. A new option has none (`[]`). The
  menu map gets `optionStockInDraft` when every option's stock effect is in the draft:
  the import, or the first option edit of a draft. Under each option row, the sheet lists
  its stock changes ("Uses more", "Uses less", the stock item, the quantity in the item's
  unit, Remove) and "Add stock change"; the stock items come from the publication read
  (`stockItems`). An option without the key says "Stock as published".
- Menu languages: a menu has one source language and at most three translations
  (`MENU_TRANSLATION_LIMIT`). `MENU_LANGUAGES` is a list apart from the languages of the
  Portal: a new guest language needs only the texts of the order page. English and
  Japanese are the choice of the owner, and another language needs a new decision. A
  translation keeps the digest of its source text. After a change of the source text, a
  guest and a screen read the source text, and not the old translation, because an old
  description can name a wrong ingredient or allergen. A publication does not stop for it.
  The mark "Translated by Sous Chef" stays in the editor and never reaches a guest.
- The first draft takes the live options: before an editor's socket opens the draft, and
  before a Sous Chef edit, a draft without options reads the merchant catalog and the food
  service snapshot, which hold no order history. When the
  live menu pins groups, one update brings them, at the pinned revisions, with their
  stock effects and their translations as a person's, and links each item to the groups
  of the live entry with its id, or else of its product. A shop with no live group gets
  no write. A failed read leaves the draft as it is, and the next editor tries again.
- A draft of phase 2 (options, no `optionStockInDraft`) gets the stock effects one time,
  at the same two moments and with the same reads: each option without a `stock` key
  takes the adjustments of the same option in the latest Commerce revision of its group
  (none when Commerce has no such option), and the flag is set, in one update. A draft
  with the flag never reads for this again.
- A change by an operation (FND-12): one call of `menu_draft.edit` holds all changes of
  one request, as a list of 1 to 20. Either each change is made, or none: the answer names
  the change that the draft refused, by its place in the list. `menu_draft.edit_undo`
  takes the whole call back from its record (FND-10). The agent and a script call them.
  People change the draft through the socket of its room.
- A new section, item, option group or option takes its id from its change and the place
  of that change in the list, so the same list a second time adds nothing. A later change
  of the list names such a record as `new:<n>`, with n the place of the change that adds
  it, from 0: an item can go into a section of the same call. The answer holds the id of
  each new record, and no text of the draft.
- The Menu Designer page (`menus`) opens on the board canvas. **Menu items**, **Screens**,
  **Google Maps** and **Checkout** (`?tab=checkout`) open sheets in the `SideDrawer`. The
  Checkout sheet is the checkout builder of Commerce (COM-04). The Portal passes it to the
  page, so Café imports nothing of Commerce. The Menu items sheet edits the draft, publishes it, sets the serving
  hours and the shop name, and shows the order page address.
- The publication is the operation `cafe_menu.publish` (FND-12,
  `areas/cafe/server/operations/menu-publication.ts`). It takes the draft revision that
  the person saw and the serving hours: keep, all day, or a schedule. An operator asks
  for it, and an owner or an admin decides it. The press of an owner or an admin on
  **Publish items** publishes. The press of an operator makes a card for each owner and
  admin, and the page says so; nothing is live before one of them allows it.
- Pantry checks each item against the stock snapshot: the product needs a `listed` offer
  in the café sales channel and an `active` consumption plan at the café that tracks
  stock. An item that fails is named in the refusal (`menu_items_not_sellable`). A draft
  that changed since the read gets `menu_draft_changed` (409).
- The card names what the publication changes: the number of items before and after,
  each new item, each item that leaves the menu, each changed or new option price, and
  new serving hours. A card is for one revision of the draft: when the draft changed
  after the request, the allow publishes nothing (`menu_draft_changed`), and the person
  or the agent asks again.
- The publication replaces menu `menu_cafe_main` of storefront `storefront_cafe` with its
  next revision. A draft without options keeps the modifier groups of each entry that
  the published menu already sells, at their latest revisions. A draft with options is
  their source: each entry pins the groups that its item links, in order. A linked group
  with a name and a named option is compared with its latest Commerce revision (the
  names, the limits, the options and prices, and the current translations in the menu's
  languages); an equal group is pinned, and a different one is written first as the next
  revision or a new group (`menu-publication-executor.ts`; an agent's publication card from
  before the operation runs it too). An option publishes its `stock` as its requirement adjustments; an option
  without the key keeps the adjustments of the same option in the latest revision. The
  comparison takes the adjustments in order, with each quantity by value and unit.
  Before any write, the executor checks each adjustment of each written group against
  the stock snapshot: the item exists, is active and has the quantity's unit as its base
  unit. Else the publication writes nothing and answers 409 `menu_option_stock_invalid`
  with `options`, the option names; Sous Chef's proposal refuses the same draft. A failed
  group write publishes no menu (`menu_options_refused`). The answer lists each changed or new
  option price (`priceChanges`). A repeated click on the same draft and menu revision
  replays.
- Serving hours: a publication with no `hours` field keeps the menu's hours, `null`
  makes it all day, and a value sets a `schedule` (an IANA time zone and slots of days
  and times). Outside the slots, the guest read of the menu leaves the menu out, so the
  order page has no menu, and checkout refuses its lines (`checkout.menu`). A board whose
  facts hold no menu entry says "Not serving now", except a pickup board (`pickup_board`,
  `portrait_pickup`).

### Boards

- The Portal names a board a menu in all page text: **Menus**, **New menu**, **All menus**,
  **Deleted menus**, "Menu for this screen". Where a text means the items of the café
  menu, it says **Menu items**, the name of that sheet. This spec, the code, the API and
  the agent tools say board. `menu_board_read` tells the agent to say menu to a person.
  The **Menu items** sheet says items for the café menu: **Publish items**, "The items
  could not be published". The permission prompts of an agent still say "the shared menu
  draft".
- A board is a shared Yjs document (`@kiji-kinetics/menu-board-crdt`) in its own room. It
  holds the title, the layout, the style tokens, 1 to 8 pages and at most 48 elements on
  each page (see "Pages and tap targets"). It never holds a price, a tax, stock,
  availability or order state.
- Layouts: `three_columns`, `two_columns`, `pickup_board` (landscape TV),
  `portrait_list`, `portrait_pickup` (portrait TV), `tablet_two_columns`, and the free
  canvas `canvas_landscape`, `canvas_portrait` and `canvas_tablet`. The board sizes are
  1600 × 900, 720 × 1280 and 1200 × 900 board units.
- Element kinds: `heading`, `section`, `featured` (the editor calls it "Product"),
  `order_qr`, `pickup_codes`, `text`, `image`, `stack`, `contents` ("Page bar") and
  `strip` ("Sliding menu"). A section lists the items of a
  menu section. A product binds one menu item, in the look `card`, `row`, `tile`,
  `price` or `story` ("Photo panel"). See "The two tablet designs" for `contents`,
  `strip` and `story`. An image names a `mediaId` of the shop's library, with `cover` or `contain`. It can
  have an `opacity` (10 to 100 per cent) and a corner `radius` (0 to 400 board units); an
  image without them hides what is under it and has square corners.
- Each property is a separate key. A placement is one atomic value: a frame and an
  ordering key in a fixed layout, a rect with its constraints on the free canvas, or a
  stack, an order and a size inside a stack. The value is one string key of the element's
  Yjs map, so two moves of one element converge to one of the two moves.
- An element whose frame or stack is gone goes to the unplaced list. A board with an
  unplaced element cannot be published (`menu_board_unplaced`).
- Style tokens: `background`, `surface`, `ink` and `accent` (`#rrggbb`), `fontDisplay`
  and `fontBody` (`serif`, `sans`, `rounded`, `mono`, `condensed`), `typeBase` (12 to 32), `typeRatio`
  (1.125 to 1.5) and `itemRow`. The presets are Paper (the default look: the cream
  ground of the Kiji palette, near-black text, sage cards and a forest green accent),
  Forest (a bottle green ground with cream text and a gold accent), Studio, Linen,
  Gallery, Newsprint, White, Night market, Journal and Slip. A board with no token has the default look, and a
  token that a board does not set has its Paper value (`MENU_BOARD_DEFAULT_STYLE`). The
  renderer sets each colour of a board as a CSS variable, also for the default look; the
  style sheet holds no colour of a board. The contrast warning below 4.5 : 1 does not stop
  a publication.
- The text rows (`line`, `leader`, `stacked`, `price_first`) show the name of their
  section in the display font over a thin line in the accent colour, and the price in
  the accent colour. `line`, `stacked` and `price_first` have a dotted rule under each
  item.
- A pickup board (`pickup_board`, `portrait_pickup`) is two halves. The frame `column_2`
  is one block of colour to the edges of the screen, at the right on a landscape TV and
  at the bottom on a portrait TV. The template puts the ready codes there. On a light
  ground the block has the accent colour and its text has the ground colour. On a dark
  ground, or when the accent is below 4.5 : 1 on the ground, the block has the card
  colour, and its codes have the accent colour (the text colour, when the accent is below
  4.5 : 1 on the card). An element in the block takes these colours. A `pickup_codes`
  element on a free canvas with the stage `ready` is a card in the same colours.
- A `pickup_codes` element shows its title in the display font, one line of help
  ("Please collect at the counter." for `ready`, "We are making these orders now." for
  `preparing`) and its codes. With no code it shows one sentence in the place of both
  ("No order is ready yet.", "No order is in the kitchen."). The sentences are in the
  language of the board, English or Japanese. A list that does not fit its box takes
  smaller codes, in steps down to 40 per cent. Measured on the two pickup layouts: 60
  codes in preparation and 32 ready codes show whole.
- Item rows: `line`, `leader`, `stacked`, `price_first`, `tiles`, `poster`, `catalogue`,
  `gallery`, `thumbnail`, `round`, `compact` and `journal`. The board sets the default with
  `itemRow`, and a section can set its own `row`. `poster`, `catalogue`, `gallery` and
  `round` put each item's photo first: `poster` on a white card with a strip for the
  name and the price, `catalogue` whole on the ground over a thin rule with a number, the
  name and the description, `gallery` on the ground, and `round` in a square
  with rounded corners and the price after the name (the value keeps its old name).
  No photo of a menu is a circle, because a circle cuts a product that is off centre:
  `round`, `thumbnail` and Slip share the corner `--board-photo-corner`. `gallery` and `round` set the section's name at the left when each
  band is wider than 900 units and has the whole width for itself, else above the photos.
  All bands of a board with the same item row share one grid (`menuBoardBandGrid`): the
  cell that gives the largest photos, and as many rows as the box of a band holds. So the
  photos of all bands have one size and line up, and a band with fewer items keeps empty
  cells. A name breaks in lines; no name and no description ends in "…". An item with no
  photo keeps a blank place.
  `thumbnail` puts a small square photo before the name and the description, under the
  section's name in condensed capitals between two rules; an item with no photo keeps
  its name in line. `compact` lists the name, the price and the description in columns.
  The board's `itemRow` is also on the board as `data-item-row`, so that a design can
  style its heading.
- A list fits its box (`board-fit.ts`). The board measures its lists where it shows: in
  the editor, in a small picture, in the screenshot and on each TV, in the fonts of the
  board and with the languages of that screen. A list that is too long gives up the room
  between its items first, then takes a smaller text (12 units or more), and then shows no
  descriptions. All
  lists of a board share one text size, and the photo labels share another, so one long
  list also makes the others smaller. A list that is still cut off, or whose text is
  below 60 per cent of the style's, takes two or three columns in its box, each 220 units
  or wider (`--list-columns`). The board keeps the columns when they show more whole
  lists, the descriptions or a larger text. A list above 60 per cent stays in one column,
  where its names break in fewer lines. Safari keeps the height of a column layout when
  its text gets another size: so a list in one column has no column layout, and a list in
  more columns is laid out anew for each size that the board tries. A row that is a grid
  of its own (`tiles`,
  `compact` and the photo rows) has no such columns. A photo keeps at least half of its cell's width as
  its height (up to 88 units; 115 units above descriptions). A box that is too small for
  the smallest text does not count for the other lists, and its rest is cut off: Sous
  Chef's look reports it. A list that fits keeps the text size of the style. The board
  measures again when the menu, the prices, the style or the size of a section changes,
  not when an element moves. One measurement of 24 items takes about 60 ms in Chrome on a
  Mac.
- A new board starts from one of `template`, `blank`, `poster`, `catalogue`, `gallery`,
  `price_list`, `leaflet`, `night_market`, `journal` and `slip` (`MENU_BOARD_STARTS`).
  Each start other than `template` needs a `canvas_*` layout, and `journal` and `slip`
  need `canvas_tablet`, else 422 `menu_board_start_unfit`. The template and
  the designs fill the board from the menu draft. The heading of a start has the title of
  the board and no small line above it: a person or Sous Chef writes one in the editor.
  Each designed menu shows the heading
  and the order QR code beside it (a square code with its title on a portrait board), in
  its preset and its item row:
  - Poster, Catalogue and Gallery: one band for each section, on shelves in menu order. A
    long section takes more than one row of photos, and short sections share a shelf when
    the photos get clearly larger. All bands stand on the cells of one grid. When a photo
    would be smaller than 96 × 72 units, the design becomes a price list in its colours.
  - Price list: the sections in columns (three on a landscape board, two on a tablet or
    a portrait board), in menu order down each column, with the columns as even as the
    order allows. The height of a section follows its number of items. A long menu takes
    more columns, each at least 290 units wide, and shows no photos when it is still too
    long.
  - Leaflet: the first half of the sections in bands of square photos, and the others as
    `compact` lists: in a column at the right of a landscape or tablet board, or side by
    side at the foot of a portrait board. A menu with too many items for photos has
    `compact` lists only.
  - Night market: the order codes and the QR code.
  - Journal and Slip: see "The two tablet designs".

  The start `template` sets the sections in columns in the same way. A menu with more than
  14 items for each list column takes the side column too: the board then has no featured
  item, and keeps the QR code at the foot of its last column.

  Each start, on a free canvas and on a fixed layout, shows the 24 items of the pâtisserie
  menu whole in one and in two languages, and 48 items in one language (75 boards drawn
  on 29 December 2026, with no text cut off). A list of a fixed layout takes two columns
  in its frame for that: `two_columns`, `portrait_list` and `tablet_two_columns` do,
  `three_columns` has frames that are too narrow and holds the 48 items in its three. A
  menu of 48 items in two languages is too long for most boards: 10 of 25 show it whole,
  and the look of Sous Chef names the cut text of the others. These numbers are for the item
  row of each start. A row with a photo for each item needs more room: in `thumbnail`, a
  fixed layout shows 24 items whole and cuts 48 off, and `three_columns` cuts 24 off.

  The Portal start screen makes landscape boards, and tablet boards for Journal and Slip.

- The Portal start screen asks **How do customers order in your shop?** A shop floor
  draws the four places where a customer meets the menu, each device with the menu
  draft, the first photos and the live prices: the **Order kiosk** at the door, the
  **Menu screen** at the counter (the first three sections as columns), the **Table
  tablet** and the **QR order page** on the customer's phone. The chosen place shows
  what it does and a status: the menu screen counts the paired screens that play a
  board; the QR order page is on when the shop has an order page address; the kiosk
  and the table tablet need that address. With an address, **See it as a customer**
  opens the address of the place. A shop with a board closes the start with the button
  at its corner. A press on the place's action opens its step, which shows the device
  of the place alone beside what the person does:
  - **Menu screen**: the styles of a new board, Poster, Catalogue, Gallery, Price list,
    Leaflet, Journal, Slip, Night market and the plain `pickup_board` layout (**Pickup codes**). The
    device and each style row draw the board that the choice makes, with the typed name,
    the menu draft and the live prices, from the same template as the server. **Start from a
    blank canvas** stays as one choice. The screen does not offer the `template` start
    of the other fixed layouts; the API and `menu_board_create` keep them, and the
    design tools change a layout later.
  - **Order kiosk** and **Table tablet**: no board. The step shows the order page
    address in kiosk mode (`?kiosk=1`), its QR code to open it with the tablet's
    camera, and the steps to lock the tablet to its browser.
  - **QR order page**: no board. The step shows the order page address and its QR code
    for table cards and the window. **Download the code** saves the code as a PNG
    picture of 1,200 pixels with a quiet edge, which the browser makes.

  A step with no order page address sends the person to Menu items. The agent needs no
  new tool for a step that makes no board: `google_profile_read` gives the order page
  address (`orderPageUrl`), and its description names kiosk mode.

### Pages and tap targets

A board with pages is a menu that a guest moves through on a tablet (Plan 230 phase 1).
It shows the menu, and it takes no order: the order kiosk and the table tablet of the
start screen have no board, and they open the QR order page in kiosk mode.

- A board has 1 to 8 pages (`MENU_BOARD_PAGE_LIMIT`). A page has an id and a title for
  people, and the pages have an order. Each page uses the layout, the style and the
  screen shape of the board.
- An element is on one page (`pageId`). The page that each board starts with is the root
  page, with the fixed id `page_root` (`MENU_BOARD_ROOT_PAGE_ID`). An element that names
  no page is on the root page, also when another page is the first one: the page of an
  element never depends on the order of the pages. So a board from before the pages is
  a board of one page, and it needs no migration: its one page is the root page with no
  title, and its draft holds no page data. When a board has page data, each new element
  names its page: the editor, the agent and the document itself write the key. When
  the root page is removed, an element that names no page is on the unplaced list.
- The rules of a board are the rules of each page: an element is placed in a frame of
  the layout or on the canvas of its page, a stack and its elements are on one page, and
  a page holds at most 48 elements (`MENU_BOARD_ELEMENT_LIMIT`). An element whose page
  is gone is on the unplaced list, as an element whose frame is gone.
- The whole board holds at most 88 elements (`MENU_BOARD_BOARD_ELEMENT_LIMIT`). A full
  element is a heading with three texts of 280 Japanese characters, a page and a tap
  target: 2,780 bytes of the stored state (measured on 31 December 2026). 88 of them and
  8 pages with full titles are 252,562 bytes, under the state limit of 262,144 bytes
  (256 KiB). A translation of each full text adds up to 2,900 bytes for an element: the
  state limit then refuses the change, as it does for a board of one page.
- An element can have a tap target (`tap`). One kind exists: `{ kind: "page", pageId }`,
  a page of the same board. A later kind, such as the detail page of an item or the
  order page, joins it with its own `kind`. The parsers refuse each other kind and each
  other key. A release and a picture with a tap target or a `pageId` that names no page
  of their page list do not parse. In a draft, a tap target whose page is gone opens
  nothing, and no reader gets it.
- A removed page takes its elements and each tap target that names it, in one change.
  The undo of that change brings the page, the elements and the tap targets back. A
  board keeps one page.
- The renderer (`board-view.tsx`) draws one page: the page that the caller names, or
  else the first page. When the caller gives a tap handler, an element with a tap target
  gets a button over it (`board-tap.tsx`): it takes the keyboard focus, its name is
  "Open" and the title of the page ("Open page 2" for a page with no title), and its
  touch area is 44 CSS pixels or more on each side on each screen size, also for an
  element in a stack: the button of a canvas element stands beside the element, so
  nothing cuts it off. Two things limit the area: the edge of the board (and, in a fixed
  layout, the edge of the column, with 12 units more), and an element in front of it.
  With no handler the element is inert: the editor, the gallery and the screenshot give
  none.
- The start `journal` makes a board with pages. No other start does.

### The two tablet designs

The owner chose Journal and Slip from four concepts on 31 December 2026. Both are for a
tablet that a guest touches, and both are made of parts that work on each free canvas
board.

- **Journal**: a page for each menu section that has items. A page shows the name of the
  section very large, a quiet list, and one tall panel with a large photo. More than 8
  sections share pages, in menu order, so that the pages are as even as the order allows.
  The page of a board has no title of its own: its name is the name of its sections
  (`menuBoardPageName`), so a new section name reaches the page bar.
  - The item row `journal` sets the name of the section above the list. The first such
    section of a page also shows the title of the board and the place of the page
    ("02 / 05"). A list has one column up to 5 items, two up to 14, and three above
    (`journalColumns`). Up to 3 items show their descriptions, and
    the panel beside the one list of a page then does not repeat it.
  - The look `story` is the panel. It shows the item of the page that a guest taps. With
    no tap it shows its own item, and when that item is not served, the first item of
    the page. An item with no photo keeps the panel, with its words at the top.
- **Slip**: the whole menu side by side in one strip that a guest slides (`strip`). Each
  section stands behind its name in tall capitals. A section holds up to 8 items in a
  column, with small square photos. One item alone gets a large photo. The end of the
  strip has the QR code of the order page, with the title and the detail of the element.
  A section with no item that is served is not in the strip.
- `contents` is the bar of the names. On a board with a `strip` it shows the sections:
  a tap slides the strip to one, and the bar follows the strip. On each other board it
  shows the pages, and a tap opens one. The bar is not a tap target of the document, so
  a new page needs no new target.
- The tapped item and the place of the strip are state of the player, as the page is.
  After 60 s with no touch the player shows the first page, its first item and the start
  of the strip.
- In the editor, a click selects and nothing opens. The drawer of a strip has a button for
  each section, to look at that part of the strip.
- The picture of `menu_board_screenshot` shows the start of a strip. `sectionId` moves
  the strip to that section. The fault report covers the whole strip: a part that the
  strip can slide to is not cut off (`data-scrolls`).
- An older player knows none of these parts. A feed read with no pages header gets
  `menuBoardPlainContent`: a `strip` becomes its sections in up to 3 columns, `contents`
  becomes its text or nothing, a `story` becomes a `card`, the row `journal` becomes
  `stacked`, and `condensed` becomes `sans`.

### The board editor

Menu Designer and the Devices touchscreen designer share the geometry, resize
handles, guides and rulers in `foundation/ui/canvas-geometry.ts` and
`foundation/ui/canvas-tools.tsx`. Both use `foundation/ui/canvas-viewport.tsx`
for pan, zoom and fit. Café supplies menu bounds and owns the board
document, collaboration and publication.

- A page strip under the canvas (`board-pages.tsx`) shows the pages. A person selects a
  page, adds one, names it, moves it one place earlier or later, and removes it. The
  editor shows and edits one page: a new element goes on that page. A removal of a page
  with elements asks a second time in place and names the number of elements; the
  person's undo brings the page and its elements back. The undo of a new page removes
  the page only while it is empty and no tap target names it: when another person or
  the agent uses the page, that step does nothing, and the editor says "Undo kept the
  page" in one line. With more than one page, the
  drawer of an element has **Page**, which moves the element (a stack with its
  elements), and **On tap**: Nothing, or one of the pages. A layout is for the whole
  board. On a change from a fixed layout to the free canvas, the elements of the other
  pages get places in a list, because the browser drew only the page that shows.
- On the free canvas, a person selects, moves and resizes elements. Edges and centres snap
  to other elements and to the board, else to an 8-unit grid. Alt stops the snap, Shift
  keeps the ratio, and the arrow keys nudge by 1 (10 with Shift).
- The drawer of a selected canvas element has **Bring to front** and **Send to back**,
  with or without the design tools. The drawer of an image sets **Opacity** (100, 75, 50
  or 25 per cent) and **Corners** (Square, Rounded 24, Round 80), and **Use as
  background** gives the image the whole board, behind every other element, with the
  `stretch` constraints. Staff (`operator`) and above upload an image to the library in
  the Images tab; only an owner or an admin deletes one.
- The editor has multi-select, a marquee, align and distribute, a layers list, duplicate,
  remove, rulers, W × H badges and red distance numbers. The screen switch in the toolbar
  (**TV**, **Portrait TV**, **Tablet**) shows the board on its own screen, where a person
  edits it, or as another screen shape shows it.
- The editor opens without the design tools. The **Design tools** switch in the style
  panel shows them: the rulers, the dashed guide bands of each screen shape, the size
  badges and distance numbers, align and distribute, the layer order buttons, the layout
  select of a free canvas, the exact position and constraints of an element, the four
  colours with their contrast, the type scale and the item rows. Without them the style
  panel has the presets, the two fonts and three text sizes (`typeBase` 16, 18 or 22),
  and a contrast below 4.5 : 1 still shows. The choice is the person's own, in
  `localStorage` (`pantry:menu-board-design-tools`). A board with a fixed layout always
  has its layout select.
- A layer names its menu section with the product count, and its product with the item
  name. A board that no screen shows has **Choose a screen** beside its publication line,
  which opens the Screens sheet.
- Undo belongs to each person. The Portal keeps the inverse of each own edit, at most 100
  steps (`HISTORY_LIMIT`). Typing in one field within 1 s is one step
  (`HISTORY_MERGE_MS`). Undo applies the inverse as a new edit. It writes back only the
  props and placements that the person's own edit changed, and it skips an element that
  another person removed. If another person changed the same prop later, undo replaces
  that value too.
- A drag writes the board one time, on release (`placeElements` at pointer up). During
  the drag, the person's presence carries the move at most every 66 ms
  (`MOVING_INTERVAL_MS`), for at most 12 elements (`MENU_BOARD_MOVING_LIMIT`) and 900
  bytes.
- Comments: a thread starts on one element. Every member reads comments, and staff and
  above write them. The Portal reads the threads again every 5 s (`COMMENT_POLL_MS`).
  Only the author deletes a comment. A delete of the first comment of a thread deletes
  the whole thread, with the replies of other people and of agents. An agent writes for a
  person: that person deletes the agent's comment as their own, so a comment of the
  agent can be taken back. A thread whose element is gone stays, marked "Not on the
  board now".
- Versions: a board keeps a version when it is made, when a person names one, at each
  release and before each restore. Before an edit, it also saves an `auto` version when
  the newest version of any kind is 10 minutes old or older
  (`MENU_BOARD_AUTO_VERSION_MS`). Thus a board that people edit with no pause gets an
  automatic version about every 10 minutes. A restore is one edit of the draft. It first
  saves the draft as `before_restore`, so a restore of that version undoes it.
- Prompt to edit: with elements selected, **Ask Sous Chef** sends the words to a new
  private Portal chat. The message carries the mark of the page, and the agent reads the
  board and the selection from the browser (`portal_screen_read`, FND-09).
  The panel shows the reply and offers to undo the agent's change as the person's own
  edit, and then **Bring the change back**.
- Agents on the canvas: each agent has its colour (`violet`, `teal` or `gold`), an
  outline, a cursor, a tag with an AI mark, and a dashed ghost box with "Generating …"
  for a new element. A move lands in one 240 ms motion. A presence bar shows the people,
  the agents and the changes of the current request. **Follow** is off by default. Only
  the person who asked sees **Stop** and the agent's last line.

### Publication and archive

- Staff (`operator`) and above publish the draft revision that they saw, with the operation
  `menu_board.publish` (FND-12). When an agent asks, the gate first draws the draft in a
  browser as each screen of the board shows it: with the languages of its screens (at
  most three different sets; the language of the menu when no screen plays the board)
  and with the live prices (`menu-board-draft-look.ts`). The gate draws each page of a
  board with pages: a board of 8 pages on screens with three language sets takes 24
  pictures. The bounds: at most three pictures at one time (`LOOKS_AT_ONE_TIME`), each
  picture gets only the elements and the images of its page, one picture has 15 s, and
  the check starts no picture after 45 s (`CHECK_DEADLINE_MS`), so it ends within 60 s.
  A page whose picture failed or did not start has no verdict, and the cut text of each
  other page still counts: the refusal and the card name the number of such pages
  (`pagesNotChecked`, "Pages that the check did not draw"). The cut texts are the sum of
  each page's worst screen. A draft that cuts text off gets
  `menu_board_text_cut_off` (422) with the IDs of the elements and the number of texts,
  and nobody gets a card: the agent corrects the draft first. With `publishCutText` the
  card names the number of cut texts, and the person decides. A press in the board
  editor has no such check, because the person has the board in front of them. If the
  browser gives no picture at all, the publication goes on without the check. The release
  freezes the title, the layout, the style, the pages, the elements and the menu copy that
  they name, with a SHA-256 digest of its canonical JSON. A board of one page gives a
  release with no page data, as before the pages: no `pages`, no `pageId` and no `tap`,
  also when its page has a title or an element has a tap target to that page. A board
  with more pages gives `pages` (each id and title, in order); an element of the root
  page names no page. A release from before the pages has no page data, and each reader
  reads it as a board of one page. When the same person repeats the
  publish of the same document and release revision, the answer is the release again. A repeat by another member gets `menu_board_release_conflict`. A stale draft
  gets `menu_board_changed`, and a stale release revision `menu_board_release_conflict`
  (409). An empty board gets `menu_board_empty` (422), and so does a board with an empty
  page: a guest who opens it sees nothing. A product or section element that
  names a menu item or section that is gone gets `menu_board_binding_missing` (422, with
  the `elementIds`). If the media address is not available, the publish gets
  `menu_board_media_unavailable` (503).
- A release with an image names `mediaBase`, the screen route
  `/v1/screens/media/<organisationId>/`. The route serves an image only while the newest
  release of an active board names it, with `cache-control: public, max-age=300`. Any
  other image answers 404.
- An owner or an admin archives a board that no screen shows, and restores it. While a
  screen shows the board, an archive gets `menu_board_on_screen` with the screen count.
  An archive ends the open editors of the board with `access_revoked`. A restore gets
  `menu_board_limit` when 12 boards are already active. An archived board leaves the
  list, the editor and the screen picker, and its images stop being public. Nothing is
  deleted.
- The address names the open board as `?menu=<board id>`. With no open board, a shop
  with a board sees the home, **Your designs**: every active board as a card with a
  picture of its draft, its name, its screens, its kind (menu screen or pickup screen)
  and its publication, then the QR order page as a card, which opens its step of the
  start. A shop with both kinds of board has a filter. Under the cards, **Start a new
  design** has the four places of the shop floor, and each opens its step; **New design**
  opens the shop floor. A press on a picture opens the board in the editor. **All
  menus** in the Menu Designer menu and under the board list (`?tab=all-menus`) shows
  the home over the open board, with **Close**. The
  Portal names an archive **Delete** and an archived board a deleted board: **Delete**
  asks a second time in place, the board moves to **Deleted menus** on the same sheet,
  and **Restore** brings it back. A board that a screen shows has a disabled **Delete**.
  With every board deleted, the start screen links to the gallery. The gallery reads each
  picture from `GET menu-boards/:boardId/picture`, which answers the title, the layout,
  the style and the placed elements of an active or an archived board.
- A new board over the limit of 12 active boards gets 409 `menu_board_limit`.
- An owner or an admin deletes a library image only when no board shows it in its draft
  or its newest release, also an archived board (409 `media_on_board`). Commerce keeps an
  image that a product shows (`media_on_product`).

### Screens

1. A TV opens `/tv`. It asks for a six-letter code from 32 letters and digits
   (`MENU_SCREEN_CODE_ALPHABET`), which lasts 10 minutes. The `screen_pairing` row
   keeps the SHA-256 of the pairing secret and of the client address.
2. A member with the operator role enters the code in **Screens** and picks a board. The
   Actor keeps the new screen with the SHA-256 of its secret. The pairing row takes the
   token `scr1.<organisationId>.<screenId>.<secret>` one time, and keeps it until the
   TV collects it: the TV's first read of the token deletes the row. An unknown code
   gets 404 `menu_screen_code_unknown`, and a code that another member took gets 409
   `menu_screen_code_used`. A pairing over 40 screens gets 409 `menu_screen_limit`.
3. The TV asks every 3 s (`POLL_PAIRING_MS`) until it gets the token. After the code
   expires or the token was collected, the poll gets 404 `menu_screen_pairing_expired`,
   and the TV asks for a new code. A TV that loses the answer with its token therefore
   needs a new pairing. After it gets the token, the TV reads
   `/v1/screens/feed`, keeps one signal socket open, and reads again at each signal and
   every 60 s (`READ_EVERY_MS`).
4. The TV keeps the last feed in `localStorage`. When the shop cannot be reached, it shows
   that copy and says that the prices and the sold-out marks are not verified.
5. A removed screen's token stops at once. Its socket closes with 4403, and the TV goes
   back to a new code.
6. A board with pages: the player shows the first page. A tap on an element with a tap
   target opens its page. After 60 s with no touch and no key (`FIRST_PAGE_AFTER_MS`),
   the player shows the first page again. The page is the player's own state: it reads
   no route for it, saves nothing and sets no timer on the first page. A new release
   keeps the page that a guest reads when the release still has that page, else the
   player shows the first page.
7. A player that draws pages sends the header `x-pantry-screen-pages: 1` with its feed
   read (`MENU_SCREEN_PAGES_HEADER`). A feed read with no such header gets the first
   page alone, as a board of one page with no tap target
   (`menuBoardPlainRelease`), with the digest of the whole release. The reason: the
   player of a TV stays open for days, and the service worker (`tv-sw.js`) starts the
   kept player when the TV has no network. A player from before the pages refuses a
   feed with a key that it does not know: it would keep its saved copy and say "not
   verified" until a person reloads it. With the header rule it shows the first page,
   and a board of one page is not affected at all. A player with pages reads a feed that
   an older player saved in `localStorage`. An older player that finds a saved feed with
   pages drops it and reads the feed again.

The Screens sheet lists each screen with its board, the last time that it was seen and an
open socket. It reads the list every 15 s. While a screen's socket is open, the list shows
the socket's last ping, and the screen's feed reads write nothing. The Actor stores the
time when the socket ends or a sweep closes it as silent. A sweep also stores it when the
stored time is more than an hour behind the socket (`SEEN_STORED_WITHIN_MS`). Staff show
another board on a screen or end the pairing. **Add a screen** is a modal with the code
of the screen, its name and its menu. The Devices page (DEV-01) only reads this list.

### Live facts

The feed has the screen, the newest release and the facts. The facts come from a guest
read of the published café menu in Kiji Checkout, as the order page reads it. For each
entry they give the price, the `compareAtPrice` only when it is above the price, the
availability (`available` or `unavailable`), and the first photo of the listing. They
also give `orderUrl` for the QR code. If Kiji Checkout does not answer, the facts are
null and the TV keeps its saved facts as not verified.

The Actor sends the signal `menu_screen_changed` to the screens at once after each of
these: a board publication (only that board's screens), a new board on one screen, a menu
publication, a new shop name, an order queue move, a sold-out mark, a new menu price,
and a Commerce outbox pass with a new event. An approved card from before the operations
(`publish_cafe_menu`, `change_menu_price`) and its reconciliation send it too. Other approved
commerce actions, such as a refund or a stock operation, send no signal. A lost signal
costs only the next timed read.

### The order queue and the pickup board

- Café › Order queue shows the orders to make as tickets, the oldest first ("To make"),
  and the ready orders as tickets with their items and **Hand over** ("Ready to collect").
  A ticket shows its pickup code (`F-062` form, from
  `commercePickupCode`), its wait since the buyer placed it or the time that the buyer
  chose ("For 15:00"), where it was sold ("QR order", "Counter", "Marketplace" or "Agent
  order"), "Started", and its lines with modifiers. The ticket of a gift order
  has a gift line under its head,
  such as "Gift · 御礼 · Tanaka": the words of the noshi and the name on it, or "Card
  message" or "Wrapping only" for a gift with no noshi. Below it are where the noshi
  goes (外のし, on the wrapping, because the buyer carries a pickup order) with what the
  words mean in the English Portal, and the card message with the line breaks of the
  buyer. `presentOrderQueueEntry` makes the gift from the `orderDetails` of the engine's
  queue entry (`presentOrderGift`, `OrderGiftView` of `@kiji-kinetics/control-api`), and
  `orderGiftLine` of the commerce contract words it, as on the order page. A
  late ticket has a pastel edge and a pastel label with the word "late"
  (`--pantry-state-warn`), as on the full screen, and it keeps the paper of the others. An order
  for a chosen time takes its place 15 minutes before that time. A read ends after 10 s
  and a move after 15 s. After 12 s with no answer the page says "No connection since".
- The page keeps one signal socket on the Organisation Actor
  (`commerce/order-queue/socket`, `ORDER_QUEUE_SOCKETS`). A signal says what changed,
  `orders` or `sold_out`, and carries no order: the page reads its checked route. Pantry
  sends `orders` when a signed engine post names an order, a fulfillment or a preparation
  ticket (`touchesOrderQueue`), at once and before the queued feed read, because the
  queue can wait 5 s for its batch. A move on a page or by an agent also sends it, and the
  feed read repeats it for a post that was lost. A sold-out mark sends `sold_out`.
- With the socket up, the page reads at each signal, at most one time in a second, and
  every 60 s. With no socket, or after a read that failed, it reads every 5 s. It pings the
  socket every 4 s. A hidden page keeps no socket and reads nothing, and it reads when it
  returns. An open full screen stays connected while it is hidden, for its sound. The
  sweep closes a socket (4403) when its session loses the role `operator`.
- The main action is **Ready**, then **Hand over**. **Start** is optional. Ready walks the
  preparation ticket through what is left, and makes the station `station_counter`
  ("Counter") when the shop has none. Hand over needs the stage `ready` and a payment
  (`order_queue_payment_missing`). Each step reads the queue again, and a stale revision
  costs a repeat, at most 10 steps (`STEP_LIMIT`).
- A move is the operation `order_queue.advance` (FND-12): the page and the agent pass one
  gate, and each move writes one line of the activity. A press on the page is the
  decision, also when a short voice command presses for the person (VOX-01).
  With queue access, the chat agent starts an order and marks it ready immediately.
  The pickup board shows the result. Hand-over closes the pickup, so the person
  confirms it first. Shop approval rules and checks on private content still apply.
  A refusal has words in both
  languages; `order_queue_refused` (422) names the step and the Commerce code.
- If the engine gives no answer to a step, nobody knows the stage. The outcome is then
  "not known", and not "nothing changed": the page reads the queue again, and the agent
  reads the order before it answers.
- **Full screen** (`?view=kitchen`) shows the same tickets over the whole screen of a
  tablet, in a larger size, the oldest at the top left. `useOrderQueue` gives the page and
  the full screen one read and one set of moves, and `OrderTicket` is the ticket of both.
  The screen shows the orders at once, with no start page. The tap on **Full screen**
  gives the full screen, the sound and a screen that does not sleep, because a browser
  gives them only after a touch; a screen that opened from its address gets them at its
  first touch. A ticket shows the code, the wait, the lines and **Ready**, and for a
  gift order the gift line with two lines of the card message. It shows no
  price and no buyer. **Exit** goes back to the page.
- A move on the full screen is held for 5 s, with **Undo**, because the engine has no
  move back from `ready_for_pickup`. Pantry sends it when the 5 s end, or at once when
  the person makes the next move or taps **Exit**. A closed page or a lost connection
  drops it: nothing was sent, and the order comes back. For 400 ms after the tickets move, a
  tap on one counts for nothing, so that a second tap does not finish the wrong order.
- An order is late after 8 minutes, or after the 5 or 12 that the device chose
  (`pantry:kitchen-late-after`, a select on the page and a switch in the header of the
  full screen), and an order for a chosen time after that time. A new
  order says "New" for one minute, or until a touch, and one read with new orders makes
  one sound. With no connection the orders stay on screen and the moves are off.
- A pickup board is a release with a `pickup_codes` element. The TV player reads
  `/v1/screens/pickup` only for such a release. The route gives any paired screen of the
  shop the codes in `preparing` and in `ready`, with no buyer. The TV
  keeps the codes in memory only, and a restart loses them.

### Sold out today

The order queue page lists the items of the published café menu with **Mark sold out**
and **Put back on sale**. A mark belongs to one variant at the menu's location, so it
holds on every menu of that location. The guest menu shows the item as unavailable,
checkout refuses it (`checkout.soldOut`), and the mark ends at the next midnight of the
shop. The stock count and the price do not change. A stale merchant revision costs a
repeat, at most 4 tries (`MARK_ATTEMPT_LIMIT`).

The mark is the operation `sold_out.mark` (FND-12), for the page and for the agent. The
caller gives the item and the state, and the server finds the clock: the time zone of
the shop hours, then the one of the menu's serving hours, then the one of the device of
the page. With none of them the mark is refused (`sold_out_no_clock`), and the words name
the Hours & roster page. An item that has the state already writes nothing. Nobody
decides a mark, because the other state takes it back: the answer to the agent names
that undo.

An item whose counted stock does not cover one piece is sold out with no mark. The list
shows **None in stock** beside it, and `sold_out_read` gives `outOfStock`. The Register
and this list use one check (`stock-covers.ts`), the check of the engine's menu.
An option of an item has no mark of its own. When the oat milk is gone, a person removes
the option from the menu or marks the item.

### Order ahead

The Menu items sheet has **Order ahead**: the shop takes an order for a pickup
time that the buyer chooses. The settings are on or off, how far ahead (today to 14
days), the length of a time slot, the orders that one slot takes, and the time when the
orders for the next day close. The serving hours of the café menu are the pickup hours,
so a menu with no hours offers no later time. The commerce engine keeps the policy and
decides each time (COM-02): the order page and an agent get the same answer.

- An owner or an admin saves the settings, with the operation `order_ahead.set`
  (FND-12). The save of the sheet names the revision that the sheet showed, and a later
  revision refuses it (`order_ahead_changed`, 409). A value that the shop cannot offer
  does not pass the input of the operation (422). When the agent asks, the person who
  asked confirms a card with each value before and after, because buyers choose their
  times from these settings. The outcome holds the settings before, so the same
  operation takes the change back.
- **Pause for today** stops every order for a chosen time until the next midnight on the
  clock of the serving hours, and **Take orders again** ends the pause. A pause is a
  step of the day, as "sold out today" is, so an operator can do it: it is the operation
  `order_ahead.pause`, which nobody decides, because the other state takes it back. With
  no serving hours the pause is refused (`order_ahead_no_hours`). The buyer still orders
  for now.
- A change that changes nothing writes nothing, and its revision stays.
- The checkout page shows **Pickup time**. The order page shows "Order my usual" for a
  buyer whose phone holds a last order. The order queue shows a chosen time as "For
  15:00".

### Hours & roster

The page **Hours & roster** (`shop-hours`, Plan 102) shows one week: when the shop is
open, and who works at which hours. The **Week** view is a grid, the people down and the
days across, so a person sees the roster of the whole week at a glance. The **Day** view
shows one day as time lines on one axis. A click on a cell or a bar opens its editor
under it, as a popover (owner, 17 December 2026). Each change has an **Undo** and a
**Redo** in the bar (⌘Z and ⇧⌘Z), also after the removal of a person or of a special
day. With changes that are not saved, a link to another page asks first, and a reload
gets the question of the browser (`LeaveGuard`). Suggested hours that nobody edited are
not a change. The route segment stays `shop-hours`, so the links of phase 1 stay valid.
The last card of the page, **Shop location**, is a part of the Commerce area with its own
save (COM-04, PRT-01).

The shop hours:

- The first row of the week, **Shop open**, shows the hours of each day, with the reason
  of a special day under them. A click opens the hours editor: **Opens** and **Closes**
  as dropdowns in steps of 30 minutes, and **Close the shop**. The change applies to
  **Each <weekday>** or to **Only <date>** (a special day, with an optional reason, such
  as a holiday). A change that moves to **Only <date>** gives the weekday back the hours
  that it had when the editor opened; **Each <weekday>** ends the special day of that
  date. **Copy to** gives the hours of a weekday to Monday to Friday, to Saturday and
  Sunday, or to all days.
- The bar says if the shop is open now, by the saved hours. In the Day view a line marks
  the time of now on the line of today, and a person drags the bar of the open hours, or
  one of its ends, in steps of 30 minutes.
- A card lists the special days to come; days in a row with the same hours are one
  line, a line opens its week, and **Remove** ends its special days. **Add a special
  day** in that card takes one date or a period, 31 days at most, **Closed** or **Other
  hours**, and one reason.
- A shop with no saved hours sees suggested hours, 10:00 to 19:00 each day, in the time
  zone of the browser.

The roster (phase 2):

- Each active person has a row with the name and the role, a cell for each day and the
  hours of the week at the right. A cell shows the shifts of the day. A click on an
  empty cell adds the shift that the person works most often in the two weeks that the
  page read (or else the shop hours of the day, or 09:00 to 17:00 on a closed day) and
  opens its editor.
- The shift editor has **Starts** and **Ends** in steps of 30 minutes, **Open to
  close**, **Usual <time>**, a copy to each other open day of the week, and **Remove the
  shift**. **Add a second shift** gives the person a split shift, such as the early bake
  and the close of the shop: it takes the free part of the day. A person has at most two
  shifts on a date, and they do not overlap: a time dropdown and a drag stop at the
  other shift. A cell with two shifts shows both, and each has its own editor.
- A dashed mark under the shop hours of a day names each time when the shop is open and
  nobody works ("Nobody 15:00–16:00"). The Day view shades the open period across the
  lanes of the people and hatches a gap. Under the grid: "The roster has N h this week."
  **Copy last week** shows when the week before has a shift for an empty cell of this
  week, for a person who is not archived; it fills those cells and keeps each cell that
  has a shift.
- In the Day view a person drags a shift, or one of its ends; a click with no move opens
  the editor. An empty lane adds a shift as an empty cell does.
- A click on a name opens the person: the name, the role and **Remove from the roster**.
  The removal archives the person: the person leaves the rows and gets no new shift. The
  save deletes the person's shifts from the shop's today on, also in weeks that the page
  did not show, and the page shows those gaps before the save. An archived person with a
  shift in the week still has a row, with "Left". **Past staff** under the grid lists
  the archived people, each with **Restore**, which puts the person back on the roster;
  the past shifts stay, and the removed shifts do not come back. **Add a person** is the
  last row of the grid.
- One **Save** saves the hours and the roster: the roster first, then the hours. A save
  that meets a change made after the read offers **Discard my changes**, which reads the
  page again. A viewer sees the hours only: no person and no error (D5).
- The page does not send the hours to Google Maps: that write is
  [Plan 105](../../../plan-105-google-maps-agent.md).
- A time clock and payroll stay integrations, because a time clock is a legal record of hours.

The records:

- The hours are the regional tables `shop_hours` (the time zone and the seven days,
  Monday first) and `shop_special_day` (one date). The roster is `staff_person` (name
  1 to 60 characters, role 0 to 40, `archived_at`, and `member_user_id`, which no page
  sets yet) and `staff_shift` (one person, one date, `starts_at_minute` 0 to 1439 and
  `ends_at_minute` 1 to 1440, start before end; the key of a shift is its person, date
  and start, and the save keeps at most two shifts for a person and date, apart).
  The roster stores no wage (D6). The Café area owns the four tables
  (`server/data/shop-hours.ts` and `server/data/staff-roster.ts`). The device alerts
  reach the hours through the port `shopHours` of
  `@kiji-kinetics/area-cafe-contract/server/shop-hours`.
- `shopHoursOn` gives the hours of a date: its special day, or else its weekday.
  `shopOpenState` says if the shop is open at an instant and when it opens next. Both
  are in `@kiji-kinetics/contract-schema/shop-hours`. `rosterWeekGaps` of
  `@kiji-kinetics/control-api` (`staff-roster.ts`) gives the gaps of each date of a
  week; the page, the roster read and the agent call this one function. A shop with no
  saved hours has no gap.
- `GET …/shop-hours` answers the week and the special days from the Monday of last week.
  A viewer reads it. The operation `shop_hours.change` (FND-12) saves them, for an operator
  or higher: the page replaces the week and the special days from that date on, and the
  agent changes one day. A save of the stored hours writes no row.
- `GET …/roster?week=<date>` answers the active people, then the archived people, the
  shifts of the week and of the week before, and the gaps of the week, by the saved
  hours. The operation `roster.people_set` (FND-12) takes the changes of the people: a
  new person, a new name or role, an archive and a restore, each with the record that
  the page read (`before`). The agent gives no id for a new person: the server makes it
  from the call, so a second run of the call adds nobody. When the agent asks, the person
  who asked confirms one card with each person before and after, and an archive says on
  the card that the later shifts go. The operation
  `roster.shifts_set` (FND-12) takes the shifts of each person and date as a list, with the
  value that the page read (`before`) and the new value. A list has no shift, one, or two in
  the order of the day that do not overlap. The save writes only the rows that change: a
  shift whose start stays is one update, and an equal shift writes nothing. A record that
  already has the new value writes nothing, so a repeat of a save writes nothing. A record
  that has neither value refuses the whole save with 409 `staff_roster_changed`, so a page
  never overwrites a change that another person or the agent made after its read. Other refusals are 422: `staff_roster_invalid`,
  `staff_person_unknown`, `staff_person_archived` and `staff_person_limit` (100 active
  people). An operator, an admin and the owner read and save; a viewer gets 404
  `organisation_role_insufficient`.
- The device alerts read the same hours (DEV-01). The QR order page gets them on each
  save (see "The QR order page").
- A change of one day is `ShopHoursChange` (`@kiji-kinetics/control-api`): a date, the
  end of a special day, or a weekday. The agent's operation makes this change.

### Prices and deals

A board never changes a price. A new price or a deal is the operation
`menu_item_price.change` (FND-12, `areas/commerce/server/operations/menu-price.ts`). It
takes the item of the published menu, the new price and `deal`. A deal keeps the earlier
price as the offer's compare-at price, and the new price must be lower
(`menu_deal_not_lower`). `deal: false` sets a plain price and ends a deal. The same price
again changes nothing.

An operator asks for the change, and an owner or an admin decides it. The card shows the
item, the price before and after, and the earlier price that the boards show. In a Slack
thread the card shows the prices and no name of an item, and the person allows it in the
Portal. The agent asks with the tool of the operation. The price step of the Bakes page
(KIT-05) calls the same operation: only an owner or an admin has that step, so the press
changes the price. Pantry then calls `update_offer` with the price and the compare-at
price, and every board, screen and the order page read the new price live, with no new
release.

A card of the older governed action `change_menu_price` (verb
`commerce.menu.change_price`) that waited before the operation can still be approved and
run. Nothing makes a new one.

### The QR order page

The shop Worker `kiji-shop` (`apps/storefront`) serves the demo shop at `shop.kiji.sh`
and the page `/shops/<merchantId>`. It shows the shop's published menu in its own
sections, with each listing's title, description and first image. The page has the look
of the shop site: a bar of the sections marks the section that the buyer reads, and the
order opens as a drawer, from a bar at the bottom of a phone and from the section bar on
a wide screen. "Checkout" in the drawer opens the full-screen checkout page (COM-04). A section with one item fills the width. A listing holds no allergens, so
the footer tells the buyer to ask the staff. A shop's own menu names each option by its
own name in the buyer's language; only the demo presentation names its oat milk with its
own text. On the order page
host `MENU_HOST` (`menu.kiji.sh`, a custom domain of the shop Worker), the page of a
shop is `/<shop name>/`. The name is a path and not a subdomain by the owner's choice: one
custom domain needs no wildcard certificate. The Worker answers 404 for an unknown name, and it moves an
earlier name, a name in capitals or another path under the name to `/<current name>/`
with 301. Every shop shares this one origin, so the Worker passes on only the buyer
routes of a storefront (`/v1/public/merchants/<merchant>/storefronts/<storefront>/…`),
and the page keys its browser storage by merchant and storefront. An owner or an admin
sets the shop name through `PUT …/commerce/shop-name`. The commerce engine keeps the
names (COM-02).

A shop tablet opens the order page in **kiosk mode** with `?kiosk=1`: the order kiosk
at the door and the table tablet of the Menu Designer start. The device keeps the mode
in its browser storage until it opens the page with `?kiosk=0`. A kiosk serves many
buyers, so it keeps no "usual" order, and after an order it asks the buyer to scan the
order's QR code or save its link, then clear the screen for the next buyer.

The page shows the shop hours of Plan 102. Under the shop's name it says "Open today
08:00–18:00" while the shop is open, and "Closed now. Opens Monday at 08:00." outside
the hours, with "today", "tomorrow", a weekday of the next week, or a date after it. The
Japanese page says the same. While the shop is closed, the checkout button stays off and
the page sends no cart, unless the buyer chose a later pickup time under Order ahead: the
engine then checks the hours at that time, and it offers no pickup time while the shop
is closed, for example on a holiday. The engine refuses a pickup checkout outside the hours with
`shop_closed`, also from an older page, and the page shows the same sentence. A buyer who
got a quote before the closing time still pays. A shop that saved no hours shows "Open
for pickup" and takes every order, as before.

Each `shop_hours.change` also sends the hours to the shop's
merchant in the engine (`PUT …/food-service/shop-hours`, COM-02 section 21), and the
answer names what the order page got: `updated`, `unchanged` (the engine had these
hours), `no_shop` (no merchant), or `failed`. A failed send keeps the saved hours; the
page then says so and keeps **Save** on, and a save again sends them. A read sends
nothing, and no timer sends.

### The steps of a counter sale

Six steps of the Register are operations (FND-12,
`areas/cafe/server/operations/counter-sale.ts`): the Register, the agent, a script and a
spoken command run the same commands of the counter.

| Operation                         | Who asks | What the caller gives                                              |
| --------------------------------- | -------- | ------------------------------------------------------------------ |
| `counter_sale.open`               | Operator | The counter, a new id of the sale, cash or terminal, and the lines |
| `counter_sale.cash`               | Operator | The sale and the cash that the customer gave                       |
| `counter_sale.cancel`             | Operator | The sale: the card payment on the terminal stops                   |
| `counter_sale.reconcile`          | Operator | The sale: Pantry asks the provider about its payment               |
| `counter_sale.manual_cash_refund` | Admin    | The sale: the whole amount goes back in cash                       |
| `counter_receipt.print`           | Operator | The sale, and first copy or reprint                                |

- **A press on the Register is the decision.** A sale at the counter has no card and no
  second confirmation for the person who stands there.
- **The agent asks, and a person decides.** Each step of the agent waits on one card: the
  items and the way to pay; the total, the cash and the change; the order and the refund.
  Until the answer, no sale opens, the drawer stays shut and no paper prints. A cash refund
  waits for an owner or an admin. The agent has no step that charges a card terminal.
- **The server finds each amount.** The cash step takes the cash that the customer gave.
  The server reads the total of the sale, refuses cash that is less, and calculates the
  change. The Register also gives the digest of the total that it showed, and a sale that
  changed since is refused.
- **An item by its name on the menu.** The Register names each key. The agent names an
  item by the `variantId` of `sold_out_read`, and the server takes the key of that item at
  a counter that sells a published menu. An item that needs a choice, such as a size, is
  refused: the person rings it up on the Register.
- **One sale for repeated requests.** The command of each step has a key that comes from
  the sale (FND-12). A second press, a second till and a second request of the agent get
  the sale as the first run left it. The drawer task has the id of the sale, so the drawer
  opens one time for a cash sale. A card for cash on a paid sale is refused in words.
- **The answer is the sale.** The outcome holds the sale as the Register reads it, and the
  drawer task of a cash step. The Register reads nothing after a step: a cash sale is two
  requests, where it was three.
- **A printer fault never changes a sale.** A fault of the receipt printer or of the cash
  drawer shows on the Register and on the Devices page, and the sale stays as it is. With
  no printer, the browser prints the receipt. The cancel of a paid cash sale (COM-05)
  opens no drawer: staff open it by hand.
- **A sale by its pickup code.** A person names a sale by the code on the receipt and the
  pickup board, and a step takes the `checkoutId`. `counter_sale_read` takes either one:
  with `pickupCode` it finds the order of that code and reads the sale of that order, also
  for a sale that staff rang up. A sale gets its code when it is paid, so an open sale has
  none, and its id comes from `counter_sale.open`. A code of no order, and a code of an
  order of another channel (`orders_read` has it), get words that say so. A shop uses a
  code again after some weeks: the answer is the newest sale of the code, and
  `olderSalesWithThisCode` lists up to four others with their time and total, so that the
  agent asks the person.
- **A sale that nobody finished.** A sale with no payment has no code, and Commerce lists
  no sale that is not an order yet. `counter_register_read` lists these sales of one
  counter (`unfinishedSales`): the id that each step takes, the state, the total and the
  time of the open. It takes them from the activity of the Organisation: each
  `counter_sale.open` of the last 12 hours without the sales that took their cash, and
  then the state of the 10 newest of them from Commerce. `more` says that the counter
  rang up more sales than the read looked at. A paid or expired sale is not in the list.
- **The cancel of a paid sale is not a step of the counter.** `counter_sale.cancel` stops
  a card payment that waits on the terminal. A paid sale is an order: its cancel is the
  governed action `cancel_order`, which an owner or an admin approves (COM-05). The read
  says which one applies now (`cancelWith`), and the refusals of `counter_sale.cancel`
  name the other path.
- **Not operations**, with the reason:
  - The card payment on a terminal (`POST …/counter-sales/:id/collection`). Its answer for
    the Square Point of Sale app holds the name of the shop as text, and an outcome holds
    no text. The agent has no step that charges a card.
  - The answer of the Square Point of Sale app (`…/handoff-result`): only the callback page
    of the Register has it.
  - The cancel of a paid sale: an owner or admin approves it in the action ledger (COM-05).
  - Ready, handover and the provider refund of the sale page keep their routes.
  - The start of a Terminal pairing on Counters & payments (COM-04): its answer holds the
    code that a person types on the Terminal. The other changes of a counter terminal are
    operations (`counter_terminal.*`, COM-04).
- The journey `counter-sale-agent` proves the steps through the gate with the chat agent.
  `counter-register-journey` and `counter-receipt-printer` prove them for the Register.

### Agents

The tools are in `areas/cafe/server/agent-tools/drafts/drafts.ts`,
`agent-tools/commerce/order-queue.ts`, `agent-tools/commerce/order-ahead.ts` and
`agent-tools/commerce/proposals.ts`. A turn
offers a tool when it holds the capability. The agent acts with the role of the person
who asked.

Fourteen changes are operations (`areas/cafe/server/operations/`, FND-12):
`shop_hours.change`, `roster.shifts_set`, `roster.people_set`, `menu_board.publish`,
`order_queue.advance`, `menu_draft.edit`, `menu_draft.edit_undo`, `menu_board.edit`,
`menu_board.edit_undo`, `sold_out.mark`, `sell_out_ask.record`, `sell_out_ask.withdraw`,
`order_ahead.set` and `order_ahead.pause`. A sold-out mark, an ask after a sell-out and a
pause of order ahead run at once for the agent, because the other state takes each one
back. The settings of order ahead and the people of the roster wait for the person who
asked.
The page, the agent, a script and a schedule make them through one gate. The shifts run
at once for the agent, because their undo gives the days back exactly. The hours, the
board and the step of an order wait for the person who asked: a buyer reads the hours,
the guests see the board, and the buyer of the order sees its step. A change of the menu
draft or of a board's draft runs at once, because its undo takes it back. In a private
chat the person who asked allows one card first, because each member reads the draft.

One call of `menu_board.edit` holds all changes of one request to one board: a list of 1
to 20 changes, each with a kind and the fields of its kind. Either each change is made,
or none: the answer names the change that the board refused, by its place in the list.
The answer holds the id of the edit and the id of the element of each change, and no
text of the board. `menu_board.edit_undo` takes the whole call back from its record
(FND-10): each later change of a person stays. The kinds are the 16 kinds of an edit
(from `rename_board` and `set_text` to `set_image_style` and `set_layer`), the 4 kinds
of a stack (`stack_elements`, `set_stack`, `move_in_stack`, `unstack`) and the 7 kinds
of the pages (`menu-board-pages.ts`): `add_page`, `rename_page`, `move_page`,
`remove_page`, `move_to_page`, `set_tap_target` and `clear_tap_target`. Each add
(`add_text`, `add_item`, `add_image`, `add_part`) takes a `pageId`, the page of its new element;
with none, the element is on the root page. So a full page does not stop an add on
another page. `add_part` adds a `section` (`itemId` names the menu section), an
`order_qr`, a `contents` or a `strip`: so Sous Chef makes a whole page of a Journal. A
part with a menu section that does not exist gets `menu_board_edit_invalid`. The answer
also holds `pages`, the id of the page of each change of a
page. In one call, `new:<n>` names the record of an earlier change of the list: as
`pageId` the page that `add_page` made, and as `elementId` the element of that change.
So one call adds a page, fills it and links it, and one undo takes all of it back. The
id of a new page comes from the call and the place of its change: the same call a
second time (the same key) makes no page, and a new call makes a new page, also with
the same title. An element on such a new page takes its id from that page too. A page that the board does not have gets
`menu_board_page_missing` (409). A ninth page, the removal of the last page, and an
element of a stack that moves alone get `menu_board_edit_invalid` (422).

Four reads (`areas/cafe/server/reads/`, FND-12) give what the pages show:
`shop_hours.read` gives the shop hours to each member. `roster.read` gives the roster of
a week to an operator or higher, with each gap as `HH:MM`. `sales.read` gives the sales
of a window (COM-04). `order_queue.read` gives the open pickups to an operator or
higher, each one with the `fulfillmentId` that the step takes, and it finds one order by
its pickup code. A gift order has `gift: { noshi, card, noshiName }`: the words of its
noshi and two marks, with no text of the buyer. The agent does not add, rename, remove
or restore a person.

| Tool                           | Capability                        | Effect    | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------ | --------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `menu_draft_read`              | `commerce.menu_draft.read`        | Read      | The draft, its revision and its item positions; the source language, the translation languages, and each text with its translation state; the option groups, each option's `stock` (or `as_published`) and each item's `optionGroupIds`; with `stockItems: true`, the shop's active stock items. Before a person opens the Menu Designer there is no draft; the tool then says so and names `menu_publication_read`                                                                                                                    |
| `menu_draft_edit`              | `commerce.menu_draft.edit`        | Operation | The changes of one request, as a list of 1 to 20: `rename_menu`, `add_section`, `add_item`, `rename_item`, `describe_item`, `move_item`, `remove_item`, and the option operations `add_option_group`, `edit_option_group`, `remove_option_group`, `add_option`, `edit_option`, `remove_option`, `set_item_option_groups`, `set_option_stock` (the whole stock effect, with each quantity as a decimal text in the item's unit). Level 1: the answer names the edit and each new record, and `menu_draft_edit_undo` takes the call back |
| `menu_draft_edit_undo`         | `commerce.menu_draft.edit`        | Operation | Takes back one call of `menu_draft_edit` by its id, with each change of its list: it removes what the call added and puts back what it replaced or removed. Each later change of a person stays. The answer names a new edit, so a second call makes the first change again. Level 1                                                                                                                                                                                                                                                   |
| `cafe_menu_publish`            | `commerce.menu_draft.edit`        | Operation | Publishes a draft revision. An operator asks, and an owner or an admin decides it on a card that names each new item, each item that leaves and each option price change. Level 3                                                                                                                                                                                                                                                                                                                                                      |
| `menu_board_read`              | `commerce.menu_draft.read`        | Read      | Boards, their `pages`, each element's `pageId` (on a board with more than one page) and `tap`, `canvasRects`, comments, the newest 20 versions, releases, screen counts, archived boards, images, and every menu item with its live price, `wasPrice` and availability; each board's `texts` with their translation states                                                                                                                                                                                                             |
| `menu_board_screenshot`        | `commerce.menu_draft.read`        | Read      | A picture of the draft of one board, as a screen shows it, and the faults that the page measured. With `pageId`, the picture shows that page, else the first page. With `sectionId`, a strip shows that section. Only the model calls it: a script cannot look at a picture                                                                                                                                                                                                                                                            |
| `menu_translation_write`       | `commerce.menu_draft.edit`        | Operation | Up to 200 translations of the texts of the menu in one change, with `option_group_name` and `option_name` targets (an option's id is `groupId/optionId`); never a source text. Level 1: `menu_draft_edit_undo` takes the call back                                                                                                                                                                                                                                                                                                     |
| `menu_board_translation_write` | `commerce.menu_draft.edit`        | Operation | Up to 200 translations of the texts of one board in one change: each names an element and a text prop; never a source text. Level 1: `menu_board_edit_undo` takes the call back                                                                                                                                                                                                                                                                                                                                                        |
| `menu_board_edit`              | `commerce.menu_draft.edit`        | Operation | The changes of one request in one board's draft, as a list of 1 to 20: the 15 kinds from `rename_board` and `set_text` to `set_image_style` and `set_layer`, the stack kinds `stack_elements` (2 to 12), `set_stack`, `move_in_stack` and `unstack`, and the page kinds from `add_page` to `clear_tap_target`. Either each change is made, or none. The answer names the edit and the element of each change. Level 1                                                                                                                  |
| `menu_board_edit_undo`         | `commerce.menu_draft.edit`        | Operation | Takes back one call of `menu_board_edit` by its id, with each change of its list. Each later change of a person stays. Level 1                                                                                                                                                                                                                                                                                                                                                                                                         |
| `menu_board_comment_add`       | `commerce.menu_draft.edit`        | Operation | A comment on an element, or a reply to a thread. Level 1: `menu_board_comment_delete` takes it away                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `menu_board_comment_resolve`   | `commerce.menu_draft.edit`        | Operation | Resolves a thread, or opens it again. Level 1: the other state is the undo                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `menu_board_comment_delete`    | `commerce.menu_draft.edit`        | Operation | Deletes a comment of the person, or one that the agent wrote for that person. A first comment takes its thread with it. Level 2                                                                                                                                                                                                                                                                                                                                                                                                        |
| `menu_board_version_save`      | `commerce.menu_draft.edit`        | Operation | Keeps the draft of now as a named version. Level 2: no step takes a version away                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `menu_board_version_restore`   | `commerce.menu_draft.edit`        | Operation | Makes the draft equal to a saved version, as one change with a record. Level 1: `menu_board_edit_undo` takes it back                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `menu_board_create`            | `commerce.menu_draft.edit`        | Operation | A new board from a layout and a start. Level 2: an archive keeps a board among the deleted ones                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `menu_board_archive`           | `commerce.menu_draft.edit`        | Operation | Archive or restore. Only an owner or an admin asks. Level 2: the other state is the undo                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `menu_screen_assign`           | `commerce.menu_draft.edit`        | Operation | Another board on one screen. Level 2: guests see it at once; the board before is the undo                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `menu_screen_languages_set`    | `commerce.menu_draft.edit`        | Operation | The one or two languages of a screen. Level 2; the languages before are the undo                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `menu_screen_remove`           | `commerce.menu_draft.edit`        | Operation | Ends the pairing of a screen. Level 2, final                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `menu_item_price_change`       | `commerce.product_price.change`   | Operation | A new price or a deal for one item of the published menu. An operator asks, and an owner or an admin decides it. Level 3                                                                                                                                                                                                                                                                                                                                                                                                               |
| `sold_out_read`                | `commerce.entity_plane.context`   | Read      | The menu items and their marks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `sold_out_mark`                | `commerce.sold_out.mark`          | Operation | Marks or clears one item. The agent gives the item and the state, and the server finds the shop's clock. Level 1: the other state is the undo                                                                                                                                                                                                                                                                                                                                                                                          |
| `sell_out_ask_record`          | `commerce.sold_out.mark`          | Operation | One customer who asked for a sold-out item, with an id that the caller makes. Level 1: `sell_out_ask_withdraw` is the undo (KIT-05)                                                                                                                                                                                                                                                                                                                                                                                                    |
| `sell_out_ask_withdraw`        | `commerce.sold_out.mark`          | Operation | Takes one ask back. Level 1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `order_ahead_read`             | `commerce.entity_plane.context`   | Read      | The order-ahead settings, and for each day the open orders for a chosen time: the count, the total of each product and the count of each time                                                                                                                                                                                                                                                                                                                                                                                          |
| `order_ahead_set`              | `commerce.order_ahead.manage`     | Operation | Changes the named settings and keeps the others, for an admin or owner. Level 2: the person who asked confirms a card                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `order_ahead_pause`            | `commerce.order_ahead.manage`     | Operation | Pauses order ahead for today, or ends the pause, for an operator or higher. Level 1: the other state is the undo                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `shop_hours_read`              | `portal.pages.read`               | Read      | The time zone, the hours of each weekday and of each date of at most 62 days, and if the shop is open now                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `roster_read`                  | `portal.pages.read`               | Read      | The people with their hours in the week, and for each date the shop hours, each shift and each gap                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `roster_shifts_set`            | `cafe.roster.save`                | Operation | Sets the shifts of people on dates (none, one, or a split shift). Level 1, with an exact undo                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `roster_people_set`            | `cafe.roster.save`                | Operation | Adds a person, changes a name or a role, archives or restores a person. Level 2: the person who asked confirms a card                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `shop_hours_change`            | `organisation.shop_hours.propose` | Operation | Changes one date or one weekday, or ends a special day. Level 2                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `menu_board_publish`           | `commerce.menu_draft.edit`        | Operation | Publishes the draft of a board to its screens, after the check for cut text. Level 2                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

- A `set_text` edit names the text that the agent read. A different text now gets
  `menu_board_text_changed`, and the agent reads the board again. A new element takes its
  ID from its change and the place of that change in the list, so the same list a second
  time adds no element.
- The agent publishes a board only after the person who asked confirms it
  (`menu_board_publish`), and it does not delete a library image.
- A board translation passes the checks of a board edit. Each language must be a
  translation language of the menu (`menu_board_language_missing`), and each target an
  element's text prop. A repeated call writes the same texts and changes nothing.
- While the model writes a `menu_board_edit` call, the Session streams a draft preview
  of the change that the model writes now, for `add_text`, `set_text` and `place_on_canvas`, at most one frame each 100 ms
  (`FRAME_INTERVAL_MS`). The preview first passes the edit's own checks. The room admits
  a preview at most every 2 s (`AGENT_PREVIEW_ADMISSION_MS`) and keeps it at most 6 s
  after its last frame (`AGENT_PREVIEW_LIFETIME_MS`). The real
  edit takes its place. The room shows an applied edit's tag for 5 s
  (`AGENT_ACTIVITY_HOLD_MS`).
- The "Pricing and promotions" skill (`data/merchant-agent-skills.ts`) names the tool.

**Sous Chef looks at a menu.** `menu_board_create` and `menu_board_edit` tell the
agent to look at the board after its last change, to correct
what is wrong and to look again, before it says that the menu is ready.

- `takeMenuBoardScreenshot` (`areas/cafe/server/menu-board-screenshot.ts`) reads one page
  of the Portal's build, `menu-board-screenshot.txt`, from the binding `ASSETS`. It writes
  the draft, the live facts and the library images into the page, and gives the page to
  Cloudflare Browser Run (the binding `BROWSER`, the quick action `snapshot`). No address
  serves the draft or its images.
- The page (`board-screenshot.tsx`) draws the board with the renderer of the editor and
  the TV. The browser window has the shape of the screen: 1280 × 720, 720 × 1280 or
  1200 × 900 pixels. The pickup codes are samples.
- The page measures each text and image (`board-faults.ts`) and names the element:
  `text_cut_off` with the board units that a text goes past the part that shows,
  `text_covered` with the element in front, `image_missing`, `low_contrast`, and
  `font_missing` with the fonts of the board that did not load. A text in
  the ink or the accent below 24 pixels needs a contrast of 4.5, and each other text needs 3. The name of a
  sold-out item and a text on an image have no contrast check.
- The picture goes to the model beside the text of the answer (`PictureToolResult`,
  FND-04). It is in no message, no activity line and no accepted history.
- The images of one screenshot have at most 12 MB (`SCREENSHOT_IMAGE_BYTES`). The report
  names an image above that as missing.
- If the browser is busy or gives no picture, the tool tells the agent to say that it did
  not see the menu.
- An idle Organisation costs nothing: only a call starts a browser. The trace
  `menu_board.screenshot` has the browser time of each call.
- The fonts of a board come with the Portal (`board-fonts.ts`): Fraunces, Inter, Noto Sans
  JP, Noto Serif JP, Zen Maru Gothic, JetBrains Mono and Roboto Condensed, each in parts
  by script, so that a browser loads only the parts of its own texts. The build puts the
  files in `/fonts/` (`apps/portal/font-assets.ts`), which answers each origin and never
  changes a file (`_headers`). A TV, the editor and the page of the screenshot load the
  same files, so a text has the same letters and the same width in each of them. The
  player of a TV keeps the files for a start with no network. A board measures its lists
  again when a font arrives. A text in a script that these fonts do not hold shows in a
  font of the device.
- Each font choice names its fonts in one place (`board-view.css`): a Latin font, then a
  Japanese font, which also holds the signs that the Latin font lacks. `serif` is Fraunces
  and Noto Serif JP, `sans` is Inter and Noto Sans JP, `rounded` is Zen Maru Gothic and
  Noto Sans JP, `mono` is JetBrains Mono and Noto Sans JP, and `condensed` is Roboto
  Condensed and Noto Sans JP, as the condensed capitals of a price list are. The fonts of the device come after
  them: a text shows in one of them while its font loads (`font-display: swap`), and when
  the Portal gave no font.
- A board with 24 items loads 40 to 120 KB of fonts in English, and 250 to 550 KB in
  Japanese or in both languages (87 boards drawn on 29 December 2026). The style sheet of
  a board lists each part of each font: 410 KB, or 68 KB in Brotli. On these boards no
  letter came from a font of the device, also not a sign such as ★ or ℃.
- Chrome and Safari show an English board with the same line breaks and text sizes. On
  12 of the 58 boards with Japanese, Safari broke a name at another letter or took a text
  one step larger or smaller, and cut no text off: it sets some Japanese serif pairs
  wider, and it rounds a layout in another way. Each screen measures its own lists.
- The page of the screenshot loads the fonts from the Portal's public origin
  (`PANTRY_PUBLIC_ORIGIN`). It waits at most 5 seconds for them, then measures the lists
  in them. When a font did not arrive, or no font at all did, the report has
  `font_missing`: the picture then has other letters than a screen.
- `wrangler dev` has no quick actions, so the tool gives no picture there. The journeys
  `pi-menu-board-screenshot` and `menu-board-publish-check` use a local Chrome in the
  place of Browser Run. That Chrome reaches no network: the Portal's build of the journey
  answers its requests for the fonts.

### What an agent reads

The reads are in `areas/cafe/server/reads/` (FND-12). Each one uses the function and the
checks of its page, and it writes nothing: a read starts no menu draft and pairs nothing.

- `order_times_read` gives how long the pickup orders took. It needs an operator.
- `terminals_read` gives the counters with a card terminal, if each one takes cards now
  and why not, and what the shop still needs. A viewer may use it. A pairing code is only
  on the Terminals page. Square does not report when a terminal was last seen; for a
  terminal on the shop gateway, `device_read` gives it. The Register and
  `counter_register_read` give the same answer for their counter, with the reason
  (`counterCardBlock`, COM-04).
- `menu_publication_read` gives the menu that guests see, and what a publication of the
  draft would add, remove or refuse. It plans with the rule of the publication
  (`planCafeMenu`). A viewer may use it.
- `menu_screens_read` gives each paired screen with its board, its connection and the time
  of the version on it. A viewer may use it. What stands on a board is the answer of
  `menu_board_read`. The key of a screen stays with the screen.
- `counter_register_read` gives the state of one counter, its open orders and the sales
  that somebody rang up there and did not finish, and
  `sale_receipt_read` gives the receipt of one counter sale with its print and drawer
  tasks. Both need an operator, as the Register does, and the answer belongs to the person
  who asked.

## Contracts

- Packages: `@kiji-kinetics/menu-draft-crdt` (`menu_draft_crdt.v2`),
  `@kiji-kinetics/menu-board-crdt` (`menu_board_crdt.v1`, with `board.ts`, `pages.ts` and
  `protocol.ts`), and `@kiji-kinetics/cafe-control-api` (`menu-boards.ts`: releases,
  summaries, the feed, facts, pairing shapes and the parsers). The order queue, sold-out,
  pickup, comment and version shapes are in `@kiji-kinetics/control-api`.
- The pages are a fourth root of the board document, `pages`, beside `board`, `elements`
  and `style`: one map for each page, with its title and its ordering key. An element
  names its page with the key `page` and its tap target with the key `tap`. The schema
  name stays `menu_board_crdt.v1`, and the `menu_board` table and each stored state stay
  as they are: a state with no page data is a valid board of one page. A board editor
  that a browser loaded before the pages stops with `invalid_document_shape` on a
  board that gets page data, until the person reloads the page.
- `OrganisationDO` (`workers/platform/src/actors/organisation.ts`) holds the rooms
  through `cafe-collaboration-rooms.ts`. Its SQLite tables:

| Table                              | Owner file                      | Holds                                                                             |
| ---------------------------------- | ------------------------------- | --------------------------------------------------------------------------------- |
| `menu_draft`, `menu_draft_review`  | `actors/menu-draft.ts`          | The one draft (`cafe-menu`, at most 768 KiB) and each staff review snapshot       |
| `menu_board`, `menu_board_release` | `actors/menu-boards.ts`         | Each board (at most 256 KiB, with `archived_at`) and each release with its digest |
| `menu_board_comment`               | `actors/menu-board-comments.ts` | Comments; the Actor writes the author kind (`person` or `agent`), name and time   |
| `menu_board_version`               | `actors/menu-board-versions.ts` | Frozen copies: `created`, `named`, `published`, `before_restore`, `auto`          |
| `menu_screen`                      | `actors/menu-screens.ts`        | Paired screens, the token hash, `last_seen_at` and `removed_at`                   |

- Global D1 (`workers/platform/migrations-global/0001_current_schema.sql`):
  `screen_pairing`, shared with Devices and written only by `foundation/control/worker/screen-pairing.ts`. The regional D1 holds the
  hours and the roster: `shop_hours`, `shop_special_day`, `staff_person` and
  `staff_shift` (see "Hours & roster").
- The Actor's commands are in `actors/menu-board-commands.ts`. The templates, the agent
  actions and the archive columns are in `templates.ts` of `@kiji-kinetics/menu-board-crdt`,
  `menu-board-agent-action.ts` and `menu-board-archive.ts`.
- Shared code for routes and tools is in `areas/cafe/contract/server/`:
  `menu-publication.ts` (`planCafeMenu`), `order-queue-commands.ts`, `media.ts` and
  `request-errors.ts`. The price action is `commerce/menu-price-action.ts`, and the menu
  action is `commerce/cafe-menu-action.ts`.

Control routes under `/v1/control/organisations/:id/`:

| Route                                                       | Role                           | Purpose                                                                                               |
| ----------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `GET menu-boards`                                           | Viewer                         | The boards and the archived boards                                                                    |
| `GET menu-boards/facts`                                     | Viewer                         | The live facts, as a screen reads them                                                                |
| `GET menu-boards/:boardId/socket`                           | Viewer (read), operator (edit) | The board's room                                                                                      |
| `GET menu-boards/:boardId/picture`                          | Viewer                         | The draft of a board, also archived, for the gallery                                                  |
| `GET menu-boards/:boardId/comments`                         | Viewer                         | The threads, with the comments that the reader may delete                                             |
| `GET menu-boards/:boardId/versions`                         | Viewer                         | The saved versions                                                                                    |
| `GET menu-screens`                                          | Viewer                         | The paired screens                                                                                    |
| `GET collaboration/menu-draft`, `…/socket`; `POST …/review` | Viewer, operator               | The draft snapshot, its room, a review snapshot                                                       |
| `GET commerce/menu-publication`                             | Viewer                         | Products, address and hours. The publication is the operation `cafe_menu.publish`                     |
| `PUT commerce/shop-name`                                    | Admin                          | The shop name of the order page                                                                       |
| `GET commerce/order-queue`                                  | Operator                       | The open pickups. A move is the operation `order_queue.advance`                                       |
| `GET commerce/order-queue/socket`                           | Operator                       | The signal socket of the page                                                                         |
| `GET commerce/sold-out`; `GET …/sold-out/:variantId/asks`   | Operator                       | The menu items and marks; the asks of today for one item. The changes are operations                  |
| `GET commerce/order-ahead`                                  | Operator                       | The order-ahead settings. The changes are `order_ahead.set` and `order_ahead.pause`                   |
| `GET commerce/order-times`                                  | Operator                       | Order times of a window of at most 32 days                                                            |
| `GET commerce/sales-timeline`                               | Operator                       | Sales for each half hour of a window of at most 32 days, with the zone of the shop hours (`timeZone`) |
| `GET shop-hours`                                            | Viewer                         | The shop hours                                                                                        |
| `GET roster`                                                | Operator                       | The roster of a week. The changes are `roster.people_set` and `roster.shifts_set`                     |
| `POST operations/:operation`                                | Operator; admin for a setting  | Each operation of this area (FND-12), such as `shop_hours.change` and `sold_out.mark`                 |

Screen routes (`control/routes/menu-screens.ts`), with no Portal session:

| Route                                            | Credential                                                    | Purpose                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `POST /v1/screens/pairings`                      | None                                                          | A new code: 429 `menu_screen_pairing_limit` or `menu_screen_pairing_busy` |
| `GET /v1/screens/pairings/:pairingId`            | The pairing secret                                            | `waiting`, or `paired` with the token                                     |
| `GET /v1/screens/feed`                           | The token; `x-pantry-screen-pages: 1` for the pages           | The screen, the newest release and the facts                              |
| `GET /v1/screens/pickup`                         | The token                                                     | The pickup codes                                                          |
| `GET /v1/screens/socket`                         | The token, as the second subprotocol after `pantry-screen.v1` | The signal socket                                                         |
| `GET /v1/screens/media/:organisationId/:mediaId` | None                                                          | A published board's image                                                 |

The capabilities are in `foundation/authority/authorization/capability-catalogue.ts`:
`commerce.menu_draft.read`, `commerce.menu_draft.edit`, `commerce.order_queue.advance`,
`commerce.sold_out.mark`, `commerce.order_ahead.manage`, `commerce.action.propose`,
`commerce.entity_plane.context`, `organisation.shop_hours.propose` and
`cafe.roster.save`. The reads of FND-12 use `portal.pages.read`.

Each change of a board, a comment, a version or a screen is an operation (FND-12): the
page sends it to `POST operations/:operation`, and the agent has the same step as a tool.
`menu_board.create`, `menu_board.archive`, `menu_board_comment.add`, `.resolve` and
`.delete`, `menu_board_version.save` and `.restore`, `menu_translation.write`,
`menu_board_translation.write`, `menu_screen.assign`, `.languages_set` and `.remove` are
in the list of FND-12. `menu_screen.pair` is for people only: a person reads the code
from the screen and types it on the Screens page, so no chat and no agent gets a code.

## Rules and limits

| Action                                                        | Viewer | Operator | Admin and owner  | Agent                                                                                                      |
| ------------------------------------------------------------- | ------ | -------- | ---------------- | ---------------------------------------------------------------------------------------------------------- |
| Read boards, facts, screens, comments, versions               | Yes    | Yes      | Yes              | `menu_board_read`, `menu_board_screenshot`                                                                 |
| Edit the draft or a board, comment, save or restore a version | No     | Yes      | Yes              | The operations of the draft, as an operator or higher. A named version waits on a card                     |
| Make a board                                                  | No     | Yes      | Yes              | `menu_board_create`, which the person who asked confirms                                                   |
| Publish a board                                               | No     | Yes      | Yes              | `menu_board_publish`, which the person who asked confirms                                                  |
| Pair a screen                                                 | No     | Yes      | Yes              | No: a person types the code of the screen                                                                  |
| Show another board on a screen, set its languages, remove it  | No     | Yes      | Yes              | `menu_screen_assign`, `menu_screen_languages_set`, `menu_screen_remove`, each on a card                    |
| Publish the menu                                              | No     | Asks     | Yes              | `cafe_menu_publish`: an operator asks, and an owner or an admin decides the card; the menu keeps its hours |
| Set the serving hours or the shop name                        | No     | No       | Yes              | No                                                                                                         |
| Archive or restore a board                                    | No     | No       | Yes              | `menu_board_archive`, on a card, if the person is an admin or owner                                        |
| Add a library image                                           | No     | Yes      | Yes              | No; `add_image` places a library image                                                                     |
| Delete a library image                                        | No     | No       | Yes              | No                                                                                                         |
| Move an order, mark sold out                                  | No     | Yes      | Yes              | Operators can start, mark ready or mark sold out directly. Hand-over needs confirmation.                   |
| Pause order ahead for today, or end the pause                 | No     | Yes      | Yes              | `order_ahead_pause`, as an operator or higher                                                              |
| Change the order-ahead settings                               | No     | No       | Yes              | `order_ahead_set`, on a card, if the person is an admin or owner                                           |
| Read the shop hours                                           | Yes    | Yes      | Yes              | `shop_hours_read`                                                                                          |
| Save the shop hours                                           | No     | Yes      | Yes              | `shop_hours_change`, which the person who asked confirms                                                   |
| Read the roster; add, remove or restore a person              | No     | Yes      | Yes              | `roster_read`; `roster_people_set`, on a card                                                              |
| Add, change or remove a shift, also a split shift             | No     | Yes      | Yes              | `roster_shifts_set`, as an operator or higher                                                              |
| Change a price or set a deal                                  | No     | Asks     | Decides the card | `menu_item_price_change`: an operator asks, and an owner or an admin decides the card                      |

| Limit                                                                                                               | Value                     | Constant                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------ |
| Active boards for each Organisation                                                                                 | 12                        | `BOARD_LIMIT`                                                |
| Elements on a page; text prop                                                                                       | 48; 280 characters        | `MENU_BOARD_ELEMENT_LIMIT`, `MENU_BOARD_TEXT_LIMIT`          |
| Pages of a board; elements on all pages of a board                                                                  | 8; 88                     | `MENU_BOARD_PAGE_LIMIT`, `MENU_BOARD_BOARD_ELEMENT_LIMIT`    |
| A screen with no touch goes back to its first page                                                                  | After 60 s                | `FIRST_PAGE_AFTER_MS`                                        |
| Menu sections, items, text                                                                                          | 20, 200, 1,000 characters | `MENU_SECTION_LIMIT`, `MENU_ITEM_LIMIT`, `MENU_TEXT_LIMIT`   |
| Paired screens; sockets for each screen                                                                             | 40; 3                     | `SCREEN_LIMIT`, `SOCKETS_PER_SCREEN`                         |
| Pairing code life                                                                                                   | 10 minutes                | `PAIRING_MS`                                                 |
| Open codes for one address (IPv6 /64 is one); for all shops                                                         | 50; 5,000                 | `ADDRESS_PAIRING_LIMIT`, `OPEN_PAIRING_LIMIT`                |
| Comments on a board; comment text                                                                                   | 300; 1,000 characters     | `MENU_BOARD_COMMENT_LIMIT`, `MENU_BOARD_COMMENT_TEXT_LIMIT`  |
| Versions of a board; version name                                                                                   | 40; 80 characters         | `MENU_BOARD_VERSION_LIMIT`, `MENU_BOARD_VERSION_LABEL_LIMIT` |
| Open sockets in a room (a 21st person or tab gets `room_full`); active agent operations and draft previews together | 20; 20                    | `COLLABORATION_SOCKET_LIMIT`                                 |
| Agent action presence                                                                                               | 900 bytes                 | `COLLABORATION_AGENT_ACTION_BYTES`                           |
| Silent screen socket                                                                                                | Closed after 90 s         | `SOCKET_SILENCE_LIMIT_MS`                                    |
| Agent proposal                                                                                                      | Lapses after 15 minutes   | `ACTION_PROPOSAL_EXPIRY_MS`                                  |

When a board keeps 40 versions, the oldest automatic versions go first, then the oldest
others. The newest named version always stays. A board and its releases have no other
retention: an archive deletes nothing, and no route deletes a board. The gallery's
**Delete** is an archive: a permanent delete would destroy the draft, the versions, the
comments and the releases, and no person asked for that.

The records of the changes that operations made in the menu draft and in the boards are
in `collaboration_draft_edit`, the table of the room module (FND-10).

- **Information flow.** Every member reads a draft, so an agent edit is an exit into a
  shared draft. A change of the menu draft or of a board's draft, a translation, a
  comment, a version and a new board are operations: the gate makes the check, the
  person who asked allows one card, and the server then makes the change (FND-12). The
  draft preview uses `passSharedDraftExit` with the scope `menu-board:<boardId>` and
  asks nobody.
- **Screens show only releases.** A draft edit, a restore, a drag, a draft preview and a
  comment never reach a screen. Pickup codes name no buyer, so any paired screen of the
  shop reads them.
- **No code on a screen.** A board has no code component. The image route answers with
  `default-src 'none'; sandbox` and `nosniff`.
- **Product photos.** A product has one first photo, and each place shows that photo: a
  Menu Designer item row, a Register key, a line of the order queue and of the kitchen screen, and
  a row of "Sold out today". The Platform adds the photo to each answer
  (`cafeProductPhotos`, `cafeVariantPhotos`); a failed photo read leaves the rows without
  photos. Other Portal lists (bakes, production requests, the Products table) read the
  photos one time for the page (`ProductPhotosProvider` of the commerce contract).
- **The Register** sells from the same published café menu, and its counter orders appear
  in the order queue as "Counter". CAFE-01 describes the operations of a counter sale and
  the rules of its money and its printer ("The steps of a counter sale"), and not the
  Register page. COM-04 owns the terminals.
- **COM-02** owns the commerce engine: the menu, its `validity`, the pickup queue, the
  preparation tickets, the sold-out marks (`checkout.soldOut`), the shop hours of the
  order page (`shop_closed`) and the shop names. Refactor 19 step 8 removed its MCP
  server for operators' own sites.
- **FND-10** owns the shared draft rooms. **FND-09** owns the read of the page that prompt
  to edit uses. **FND-07** owns the flow check. **DEV-01** reads the screen list.
- **Out of scope:** merchant websites, a vector pen, code components, several agents from
  one request and a replay of the board history. Of Plan 230: a tap target to the detail
  page of an item or to the order page, a translation of a page title, and a mark of a
  tap target in the editor's canvas.

## Open work

- A board shows no stock count ("3 left"). A shop with no shop hours and no serving
  hours has no clock of its own: a sold-out mark of the page then ends at the midnight
  of the device, and the agent cannot mark an item.
- The shop hours and the menu's serving hours (`validity`) are two settings. A menu
  outside its hours is gone from the page; a shop outside its hours shows its menu and
  takes no order.
- The Portal edits one menu. A second menu, for example a morning menu, needs the commerce
  engine API.
- Not built: shop domains through Cloudflare for SaaS, printed table cards, offline
  editing, several products in one drag, a drop into a fixed frame under the pointer, a
  collapsible left panel, and an undo of an agent's board edit (a person removes the
  element).
- The board stopped two times in production with `invalid_message` during an agent
  edit; the cause is not known. The room writes `collaboration.socket_refused` with the
  cause, and no later case is recorded.
- Not run: a real TV, a second real person, a real model route to a viewer's browser, and
  a menu screenshot through Browser Run in production.

## Sources

- Plan 40B. Where it differs from the
  code, this spec follows the code. Its evidence in the archive:
  [Phase 1](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40b-phase-1.md),
  [Phase 2](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40b-phase-2.md),
  [Phase 3](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40b-phase-3.md),
  [Phase 4](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40b-phase-4.md),
  [Phase 5](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40b-phase-5.md),
  [Phase 6](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40b-phase-6.md),
  [Phase 7 browser journey](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40b-phase-7/board-agent-browser.json).
- The commerce contract: [the commerce spec](../../../../services/commerce/docs/spec.md).
- E2E journeys in `workers/platform/tests/e2e/`: `menu-board-screen.test.ts`,
  `cafe-menu-publication.test.ts`, `pi-cafe-menu-publication.test.ts`,
  `cafe-menu-roles.test.ts`,
  `order-queue.test.ts`, `kitchen-order-screen.test.ts`, `kitchen-order-signal.test.ts`,
  `chat-agent-order-queue.test.ts`, `order-queue-operation.test.ts`, `menu-draft-operation.test.ts`, `menu-board-operation.test.ts`,
  `menu-board-publish-check.test.ts`, `menu-board-pages.test.ts` (three pages through the
  operations, the check of each page, the feed for a player with and without pages, and
  the Portal's player in a local Chrome: a tap, the keyboard and the minute with no
  touch), `menu-board-tablet-designs.test.ts` (Journal and Slip from their starts, a page
  that Sous Chef completes, the taps and the slide of a guest, and the form for an older
  player), `order-ahead.test.ts`, `cafe-shop-hours.test.ts`,
  `cafe-shop-hours-order-page.test.ts`, `cafe-roster.test.ts`,
  the `pi-menu-board-*.test.ts` journeys
  (together, price, style, rows, comments, history, stacks, create, products, image,
  archive, one-allow) and `chat-menu-board-permission-live.test.ts` (a real model).
- In `services/commerce/tests/`: `sold-out-and-slots-journey.test.ts` and
  `expired-lot-journey.test.ts`.
- Browser journeys in `scripts/plan-40b/` (`run-browser.py`): the `browser-*.js` files
  for the screen, the start screen, products, images, the image delete, the gallery
  (delete and restore), the chat, the price card
  and the agent, and `order-page-journey.js` (`run-order-page-journey.py`). The kitchen
  screen is in `scripts/plan-97/` (`run-browser.py`).
