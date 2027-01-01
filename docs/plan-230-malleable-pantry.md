# Plan 230 — A Pantry that each bakery shapes: the board as the unit

Status: a study, not approved. Three first parts are built: the pages and tap targets of
phase 1, the tablet designs Journal and Slip on them, and the two catalogue reads of
phase 2. Sections "Phase 1" and "Phase 2" name what is still open in them. Phases 3 to 6
are not started, and section 13 has the decisions that they wait for. The owner asked for
the study on 31 December 2026. The facts are from `dev` `9f1877a32`, before the two parts. A second
reader checked the document against the code on the same day, and its findings are in
sections 3, 6, 7 and 12.
The sizes of the phases are not measured: phase 1 measures them, as the pilot did for
[Plan 200](plan-200-agentic-native.md).

Owner: the Café area owns the board document until a second area needs one (section 6.7).
The foundation owns the catalogue and the generic blocks.

## 1. The question

No two bakeries work the same way. One sells at a counter, one has a café, one sends
boxes to offices. Pantry has one fixed set of screens for all of them today.

"Malleable software" is software that its user reshapes. Three new tools show the idea:
Pi Roam, Rex Blocks and Shopify Shell (section 4). The owner's question on
24 December 2026 was not about these tools. It was: what does Pantry look like when each
bakery shapes it to its own setup?

This study answers four questions:

1. Which parts of Pantry stay fixed, and which parts bend?
2. What is the unit that a bakery, or Sous Chef, shapes?
3. How does a shaped screen reach the records, with the same rights and the same record
   of each change?
4. In which order do we build it, so that each step is useful alone?

## 2. The answer in one page

- **The base stays fixed.** Records, operations, levels, rights, information flow, money,
  tax, allergens and history do not bend. A bakery cannot add a record type, lower a
  level or go around the gate.
- **The screens bend.** What a screen shows, how it looks, which actions it offers, how
  many pages it has, where it plays and for whom.
- **The unit is the board.** Pantry already has a malleable document: the menu board. It
  is data and not code. People and Sous Chef edit it in a shared draft. Sous Chef looks at
  a picture of it. A publish is an operation, and a paired screen plays the release. This
  study does not add a second concept. It lets the board grow in steps: pages, data
  blocks, controls, and Sous Chef as the builder.
- **A board is one more caller.** Plan 200 made the operation the unit of Pantry: "the
  page, the agent, a script, a schedule, Slack and voice are callers". A board that shows
  a read and offers an operation is one more caller of the same gate. The gate must know
  this caller: a press on a board is not a press on a built page (section 6.3).
- **Data first, code last.** Each step keeps the board a closed, typed document. A block
  that holds code which Sous Chef wrote is the last step, behind its own decision
  (section 9).

Phases 1 and 2 are small, because the hard half exists: one gate, 156 operations, 80 named
reads, shared drafts and an agent that sees its own design. Phases 3 and 4 need decisions
about the gate, the rights and the Portal before any code.

## 3. Where we are

### 3.1 What a shop can shape today

| Surface              | What the shop sets                                                 | Kind             |
| -------------------- | ------------------------------------------------------------------ | ---------------- |
| Menu board           | A free layout of typed elements, colours, fonts, languages         | Free, typed      |
| Saved commerce view  | A source, a filter, sorts, columns, a grouping, at most 16 fields  | Typed, records   |
| Checkout             | Nine options: accent colour, corners, font, pictures and five more | Fixed options    |
| Storefront           | The name and the menu. The look is one of three built variants     | Fixed            |
| Kitchen order screen | "Late after" 5, 8 or 12 minutes, for each device                   | One option       |
| Today page           | Nothing. The order of the blocks is in code                        | Fixed            |
| Portal pages         | Nothing. The 34 pages are a static, typed record                   | Fixed            |
| Portal theme         | A palette and a mode, for each person, not for each Organisation   | Personal options |

Two typed documents that a shop shapes exist: the menu board, which is a free layout, and
the saved commerce view, which is a table or a board of records.

A shop also shapes behaviour with typed data, with no code: a schedule, a cue rule, Brain
Memory, agent skills and a recipe workflow. Most of these are documents with immutable
revisions, and Sous Chef proposes a change for a person to accept. An event watch ("tell
me when") is a row of one person. No shop-defined code exists anywhere in Pantry.

### 3.2 The board today

A board is a Yjs document ([CAFE-01](specs/areas/cafe/01-menus-boards-and-the-order-queue.md)):

- **Closed vocabulary.** Eight element kinds: `heading`, `section`, `featured`,
  `order_qr`, `pickup_codes`, `text`, `image`, `stack`. The parser refuses an unknown kind
  and an extra key. An element holds flat keys with short texts.
- **Binding by id.** An element names a menu section, an item or a picture. The renderer
  joins the live facts: price, sold out, photo, pickup codes. The board holds no price.
- **Shared draft.** People edit on a canvas. Sous Chef edits with `menu_board.edit`, 1 to
  20 typed changes, level 1, with an undo.
- **Agent sight.** `menu_board_screenshot` draws the draft in a browser and returns a
  picture and measured faults: text cut off, text covered, an image that is missing, low
  contrast, a font that is missing.
- **Publish.** `menu_board.publish` is level 2. A release is frozen with a digest. A
  screen shows only a release.
- **Player.** A paired screen has a token that names one screen. Three routes take the
  token: the feed, the pickup codes and a signal socket. It has no write route. The Actor
  records when it last saw the screen. The feed holds guest-level menu facts, and they are
  not named reads. The player keeps the last feed for a network fault.
- **Cost.** A draft that nobody changes writes nothing.

What a board cannot express today:

- A second page, a link, a button, an input, a condition or a schedule.
- A fact outside the café menu: stock, a bake plan, an order in detail, a sale, a task.
- A reader other than a guest.
- An order. The order kiosk and the table tablet have no board: they open the order page
  of the storefront in kiosk mode.

### 3.3 The gate, the reads and the rights

- **Operations.** The registry holds 156 operations: Kitchen 43, Café 38, Books 23,
  Commerce 18, Inbox 14, Devices 13, and 7 more. A page calls one route for each of them,
  `POST …/operations/:operation`, and the gate does the checks
  ([FND-12](specs/foundation/12-operations.md)).
- **Reads.** 80 named reads exist, each with a strict input and a bounded view. One
  generic route serves them. Most Portal pages still use their own routes. Each read
  needs a member: its readers are the roles of a page, each member, or the asker.
- **The description is data, in parts.** An operation holds its id, its input schema, its
  words in English and Japanese and its refusals. The agent finds a definition with
  `tool_search`. The MCP server lists the input schema of each read that may leave. No
  control route lists the operations and the reads, and no read exposes the schema of its
  view. A field of a view has no words in either language.
- **Actors.** The gate knows a person (through a page, a voice or an agent) and a
  workflow. A paired screen is not an actor.
- **A press on a page is the decision.** For levels 1 to 3 a press on a page runs the
  operation with no card, by the role of the member who is signed in. The gate makes no
  flow check for it, because the input is the person's own words. A spoken phrase decides
  level 2 at most.
- **Information flow.** A read states its readers. A page read has no flow check, because
  only the member who is signed in sees it. An exit that each member reads refuses private
  content.

### 3.4 What Sous Chef can run and show

- **Code Mode** runs one script that Sous Chef wrote, in a virtual machine in a Worker
  with no binding. The script calls the same tools through the same checks, and it
  returns text to the model. It draws nothing for a person.
- **The chat** shows a typed timeline and a fixed set of Markdown blocks and cards. Sous
  Chef cannot show a page of its own.
- **Two frame patterns exist** between origins, both with messages that check the origin:
  the checkout preview and the payment frame.

## 4. What the tools teach

I read the public pages of each tool again on 31 December 2026. I did not run them.

| Tool           | The unit                                     | Where it runs                         | How the agent sees its work |
| -------------- | -------------------------------------------- | ------------------------------------- | --------------------------- |
| Pi Roam        | A plugin (code). Its canvas board is data    | The user's machine, no sandbox yet    | A picture and the item data |
| Shopify Shell  | Apps, pages and automations made from a chat | Not stated                            | Not stated                  |
| Shopify Canvas | The theme code of the store                  | Not stated. A render of the real code | Screenshots                 |
| Rex Blocks     | A block written in Lua, for a terminal       | An outside process                    | Calls from the command line |
| Liquid Surface | A script against a typed catalogue           | A Web Worker, no browser interface    | Not stated                  |

Patterns that two or more tools share:

1. **A declared contract.** The unit reaches the host only through a list of components
   and actions that the host declares. Liquid Surface makes this strict: a typed catalogue,
   and the host checks each value.
2. **The catalogue is the prompt.** The agent learns what it can build from the same
   catalogue that the host enforces.
3. **Draft first.** Shopify Shell stages each change as a draft for review.
4. **The agent checks its work by eye.** Pi Roam and Shopify Canvas give the agent a
   picture.
5. **The chat is the builder.** A person who does not code makes the unit by a talk with
   the agent.

Where Pantry stands:

- Patterns 3, 4 and 5 exist for the board.
- Pattern 1 exists inside the Worker (operations and reads are typed), but not as a
  contract that a board can bind to.
- Pattern 2 exists for the agent in parts (`tool_search`), and not for an editor.

The tools differ most in the unit. Shopify and Pi Roam let the agent write code. Liquid
Surface lets it write a script inside a strict box. Pantry's board lets it write data.
For a shop that handles money and allergens, data is the right first unit: a parser can
prove what a board can do, and nobody can prove that for code.

## 5. Fixed, and what bends

| Stays fixed                                               | Bends for each bakery                                           |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| Record types and their stores                             | Which facts a board shows, and in which order                   |
| Each operation: input, outcome, level, undo, refusals     | Which operations a board offers as a control, with which values |
| Rights: capabilities, roles, policy, grants               | Who a board is for                                              |
| Information flow labels and the writer marks              | The look: layout, colours, fonts, pictures, languages           |
| Money, tax, allergen facts and food safety facts          | The words on a title and a note                                 |
| The activity line and the history of each record          | Pages and the path between them                                 |
| The words of an operation, a refusal and an approval card | Where a board plays: a TV, a tablet, a page of the Portal       |
| The limit of each level: who decides, and on which device | When a board plays: a time of the day, a day of the week        |

Three rules follow, and each one is a check in code, not a promise:

1. **A board holds no fact.** It names a read. The renderer joins the fact at the time of
   the read, as a board does today for a price.
2. **A board holds no rule.** It names an operation. The gate decides the level, the
   rights and the card. A board cannot give a level, a role or the words of an action.
3. **A board holds no code.** The parser refuses what it does not know. Section 9 is the
   one exception, and it is a decision of its own.

## 6. The design

### 6.1 The board grows

The board gets three new parts. Each part is a typed addition to the same document.

- **Pages.** A board has 1 to 8 pages. An element can have a tap target: a page of the
  same board, a detail page for the item that was tapped, or the order page of the
  storefront. A page can hold a strip that moves sideways. A tap target is not an
  operation. A board with pages is a display that a guest moves through. It takes no
  order: the order page in kiosk mode stays the order surface. After a time with no
  touch, the player returns to the first page.
- **Data blocks.** A block names a read and its input, and it maps fields of the view to a
  typed form: `list`, `table`, `figure`, `status` or `cards`. The `table` and the `cards`
  take their vocabulary from the saved commerce view (filter, sorts, columns, grouping),
  so that Pantry has one way to describe a table of records. A binding is a new value
  type of an element: today an element holds only short texts.
- **Controls.** A `button` names an operation and gives each input a fixed value or a
  field of the row that it stands in. Section 6.3 says what a press does.

An input that depends on the day or the person comes from a small closed set: `today`,
`this_week`, `the_member`. It is a name, not a formula.

The vocabulary stays closed. A new kind is a change of the schema, with a review, and not
something that a shop adds.

### 6.2 The catalogue

A board can bind only to what the catalogue lists. The catalogue is one read of the
foundation, in two parts: `definitions.read` lists short entries, and `definition.read`
gives one entry with its schemas. The name is not "catalogue", because a search for the
product catalogue of a shop must not find it.

- Each read: its id, its words in both languages, its input schema, its view schema with
  words for each field, and its readers.
- Each operation: its id, its words, its input schema, its level and its capability. An
  operation for people only (`humanOnly`) is not in it.
- The answer holds only what the asker may use. Each entry says how: by a press on a
  page, where the role decides, and by an agent for this person, where a capability
  decides. An editor of a board needs the first fact, and Sous Chef needs the second.
- It answers for the kind of operation or read. The gate still decides for one record.

It serves three callers:

- **The editor** shows what a person can add, and it builds the form for a control from
  the input schema.
- **Sous Chef** reads it to compose a board. It adds the view of a read to what
  `tool_search` gives today.
- **The publish check** proves each binding of a board against it.

Two gaps close with it: a read exposes the schema of its view, and one route gives the
schemas. The words for the fields of 80 views are the larger part of the work.

### 6.3 A press on a board

A press on a built page is the decision of the member, with no card. This is right for a
page, because Kiji wrote the page: the button says what the operation does.

A board is different. Its author can be any member with the right to edit, or Sous Chef
with a level 1 edit. So the design has five rules:

1. **A new way to call.** A press on a board reaches the gate as a person "through a
   board". It is not "through a page". The activity line names the board and its release.
2. **The host says what happens.** The words of a control come from the operation, in the
   language of the member. The author adds a note, and cannot replace the words.
3. **Level 1 runs, with the undo.** Level 2 and higher get a card that the host draws,
   with the words and the true values of the operation. The member confirms on the card.
4. **The input is not the person's own words.** A fixed value or a field of a row came
   from the author or from a read. The gate makes the flow check for it, as it does for an
   agent.
5. **The publish follows the controls.** A board with a control needs, for its publish,
   the decide role of each operation that it binds. Its level is the highest level of
   those operations, and level 2 at least. Sous Chef can ask for this publish, and a
   person decides it.

A paired screen never calls an operation.

### 6.4 Who reads a board

| Audience                  | Example                         | Who is the reader                   | What it can bind                           |
| ------------------------- | ------------------------------- | ----------------------------------- | ------------------------------------------ |
| Guests                    | The menu on a TV or a tablet    | The screen token, as today          | The fixed feed of today. No named read     |
| A member who is signed in | A board as a page of the Portal | That member                         | Each read and each operation of their role |
| Each member, no sign-in   | A board on the kitchen wall     | Nobody today: this needs a decision | Nothing until decision 4                   |

- A board states its audience. The publish check refuses each binding that the audience
  may not read, and the gate checks again at each read.
- A board for members with no sign-in needs a new kind of reader: a paired screen that
  may read what each member may read. No read allows that today, because each read needs
  a member. This is a change to the rights model, and it is decision 4 in section 13.
- A board for a member who is signed in needs no new reader.

### 6.5 Where a board lives and plays

- **Store.** The same store as today: a Yjs room of the Organisation Actor, immutable
  releases, versions. An idle Organisation writes nothing.
- **A paired screen** plays a board for guests.
- **One page of the Portal, "Boards"**, plays a board for a member who is signed in, at
  one route with the id of the board. The set of Portal pages stays a static, typed
  record: the page is one entry of it, and the boards inside it are data.
- **This reverses a deferral.** [PRT-01](specs/surfaces/portal/01-portal.md) defers
  configurable dashboards and layout changes by an end user. The page "Boards" is that
  feature, in one place. Each page also has a fixed list of reads for the chat today, and
  the list of this page depends on the board. Both are decision 5.
- **Not a replacement.** A built page stays the built page. A board does not replace
  Orders or Books. It is the place for the screen that Pantry did not build.

### 6.6 Sous Chef builds a board

The path exists for menus, and it stays the same:

1. A person says what they need: "a board for Saturday with each bake, its tray count and
   who does it".
2. Sous Chef reads the catalogue, picks the reads, and edits a draft with typed changes
   (level 1, with an undo). The person sees each element appear.
3. Sous Chef looks at the picture and the fault report, and corrects the draft.
4. The person publishes, or Sous Chef asks to publish. The publish check proves the
   bindings and the audience.

One rule is new for step 3. The picture tool has one capability today, and it sends the
facts of the board to a browser. For a data block, each read runs through the read gate
with the authority of the turn, and the picture carries the label of what it shows. A
read that the turn may not make draws as an empty block.

Each of these steps is an operation, so a script, a schedule and a voice can do them too.
This is the rule of Plan 200, section 10, applied to boards.

### 6.7 The layers

The board stays in the Café area for phases 1 to 4.

- A binding is an id, and not an import. A board that names a Kitchen read imports no
  file of the Kitchen area. The gate resolves the id.
- The foundation gets the catalogue and the renderers of the generic blocks. The Café
  board uses them as it uses the shared UI today.
- A move of the board to the foundation is a refactor of its own. The second reader
  counted about 25,000 lines, 19 journeys and six tables that change their owner, and the
  board package imports the Café menu draft package. Do it when a second area must own a
  board of its own kind, and not before.

### 6.8 Changes of the document over time

- **Old boards.** A board of today is a board of one page with no binding. It stays valid
  with no migration, and its frozen releases stay readable.
- **Old players.** A paired TV keeps the player page and the last feed. A release that an
  old player cannot read must not blank the screen: a board that uses no new part writes
  no new key.
- **A read that changes.** A view has a version. A board names the version that it was
  published against. A binding that no longer fits draws as a fault block, and the owner
  gets one item on "Needs me". No sweep runs over the boards of each Organisation, because
  a sweep costs an idle Organisation money.
- **Fresh data.** A data block takes the signal of its read, where the read has one, and
  the feed of the player in the other cases. It adds no poll of its own.
- **No copy of member records on a device.** The offline copy of today holds guest menu
  facts. A board with a data block for members keeps no offline copy.
- **Limits.** Each new part gets a number before it is built: pages, elements for each
  page, bindings, rows that a block draws. Phase 1 sets the first ones from measured
  sizes.

## 7. Economics

- **Shop value.** A bakery gets the screen that fits its day, and it does not wait for a
  release. The first requests are easy to name: a counter tablet with pages, a list of
  the bakes of the day, a pickup board in the shop's own words.
- **Our cost.** Each custom screen that we build by hand is a feature that one shop uses.
  A board costs us nothing for each shop after the block family exists.
- **The risk of support.** Fifty shops with fifty boards could mean fifty kinds of fault.
  The closed vocabulary limits this: each board is made of the same blocks, bound to the
  same reads, and one fault report checks each of them.
- **Idle cost.** A board that nobody plays and nobody edits costs nothing: no alarm, no
  poll, no write.
- **Cost of a board that plays.** The player reads its feed each 60 seconds and holds one
  socket that sleeps. That is 43,200 feed reads in 30 days for one screen. Each feed read
  is one request to the Worker, one call of the Organisation Actor and one call of Kiji
  Checkout. The cost of one screen for 30 days is not measured. Measure it in phase 1 with
  the guard journey `idle-tenant-cost`, before a data block adds a read to the feed.
- **Cost of a picture.** The code gives a picture at most 15 seconds of a browser. At
  USD 0.09 for a browser hour, this is at most USD 0.0004, plus the model tokens. A board
  of 8 pages needs 8 pictures for one check.

## 8. The phases

Each phase lands alone, and the product works after each one. A phase starts only with
the owner's word.

| Phase | Name             | What a bakery gets                                        | Needs a decision first |
| ----- | ---------------- | --------------------------------------------------------- | ---------------------- |
| 1     | Pages            | A tablet menu with pages and taps                         | No                     |
| 2     | The catalogue    | Nothing to see. Sous Chef and the editor know what exists | No                     |
| 3     | Data blocks      | A board in the Portal that shows records of the shop      | Decision 5 (the page)  |
| 4     | Controls         | A board in the Portal with buttons                        | Decision 3 (the press) |
| 5     | Sous Chef builds | "Make me a board for …" in the chat                       | No                     |
| 6     | Code blocks      | A block that the typed kinds cannot express               | Section 9              |

A board for members on a paired screen, with no sign-in, is outside the phases. It waits
for decision 4.

### Phase 1 — Pages

- The board document gets pages and tap targets. The player handles a tap and returns to
  the first page after a time with no touch.
- The editor shows the pages. The picture tool and the fault report work for each page.
- The owner chose Journal and Slip from the four tablet concepts of 30 December 2026.
  Both are built in this phase, with a photo panel that follows the tapped item, a strip
  that slides and a bar of names
  ([CAFE-01](specs/areas/cafe/01-menus-boards-and-the-order-queue.md)). The Case and
  Marquee are dropped.
- It also measures the size of a change of the board document and the cost of a screen
  that plays, for the phases after it.
- Done: a journey makes a board of three pages, publishes it, and a player in a browser
  moves through the pages by taps. Sous Chef does the same in a chat journey.
- Still open (1 January 2027):
  - A look at Journal and Slip on a real tablet and in Safari.
  - One chat run with a real model that makes a tablet menu.
  - A setting for the centre of a photo. Without it, a wide photo whose product is not in
    the middle loses a small part of the product.
  - The start Price list cuts off its last item when each section has a note and the board
    shows a second language. The fault report of the board names it (`text_cut_off`).
  - A detail page for one item, as a second kind of tap target.
  - The cost of one playing screen for 30 days. The size of the document is measured.

### Phase 2 — The catalogue

- `definitions.read` and `definition.read`, and the view schema of each read. Words for
  each field of a view are a second step.
- The chat can use it at once.
- Done: a journey reads the catalogue as an owner and as a viewer, and the viewer gets
  fewer entries. Each read and each operation of the registry that is not for people only
  is in the answer of the owner.
- Still open (1 January 2027): the words for each field of a view, and a filter by area.

### Phase 3 — Data blocks

- The binding as a value type of an element, the generic blocks, and the closed set of
  inputs.
- The audience of a board, the publish check of each binding, and the page "Boards" for a
  member who is signed in.
- The picture tool reads through the read gate.
- Done: a journey makes a board with a list of one Kitchen read, publishes it, and a
  member sees the rows on the page "Boards". A member whose role may not make that read
  sees the refusal of the read, and not the rows. A read whose view changed draws as a
  fault block.

### Phase 4 — Controls

- The `button`, the press "through a board", the card of the host, the flow check of the
  input, and the publish that follows the controls.
- Done: a journey presses a control of level 1 and uses the undo, presses one of level 2
  and confirms the card of the host, and a member without the right gets the refusal of
  the operation. A board with a control cannot be published by a member who lacks the
  decide role of its operation. Each press makes an activity line that names the board.

### Phase 5 — Sous Chef builds

- The edit operations get the new change kinds. Sous Chef reads the catalogue.
- An evaluation, as Plan 200 section 9.4 does: 30 requests for a board in English and
  Japanese. Two limits stop the phase: fewer than 90% of the boards pass the publish
  check, or one board binds a read that its audience may not read.
- Done: the chat journey of section 6.6, with a real model, one time a day at most.

### Phase 6 — Code blocks

Section 9. It does not start with this plan.

## 9. Code that Sous Chef writes

This is what Pi Roam and Shopify Shell show, and it is the most powerful step. It is
also the only step that breaks rule 3 of section 5. CAFE-01 states "A board has no code
component", and it puts code components out of scope.

**The design, if we build it:**

- A `frame` block holds a small web page that Sous Chef wrote. It is one more kind of
  the closed vocabulary.
- It plays in a frame of its own origin, with its own strict content policy and no
  network. The payment frame is the pattern.
- It reaches Pantry only by messages that check the origin, through the catalogue. The
  host gives it the views of the reads that the board binds. The frame never holds a
  token.
- A message from a frame is not a press of a person. A frame can ask for an operation
  that the board lists, and the host then shows its own card to the member, for each
  level. The member's press on that card is the decision.
- Its source is an immutable revision. A person with the right role reviews the picture
  and approves the release.

**Why not now:**

- Nobody has asked for a screen that the typed blocks cannot express. We do not know
  that case yet.
- Each tool that does this is in an early state, and none of them states an independent
  review of its sandbox.
- A fault in a block with code is a fault in a shop that takes money. A typed block has
  no such fault class.

**Conditions to open the decision:** three real requests that phases 1 to 5 cannot
serve, and a security review of the frame design by a second party.

## 10. How this joins Plan 200

- A board is a caller. It adds no operation and no read of an area. The foundation adds
  one read, the catalogue, and one way to call the gate, "through a board". So phases 3
  and 4 can bind only to areas that Plan 200 moved. On 31 December 2026 that is 156
  operations and 80 reads.
- The catalogue adds to the search over the operations that Plan 200 gives the agent:
  the view of each read, and a route for an editor.
- "A new page names its reads, or it does not compile" has the same effect for a board: a
  board names its reads by construction, so the chat can read each board.
- A spoken command needs no change. Each edit of a board is an operation, and a voice
  reaches it through the gate.

## 11. Risks

| Risk                                        | Answer                                                                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| A board shows a fact to the wrong reader    | A board states its audience. The publish check proves each binding, and the gate checks each read again           |
| A control hides what it does                | The host draws the words of the operation and the card. The author adds a note only (section 6.3)                 |
| A board becomes a way around a level        | A control names an operation and nothing more. The publish needs the decide role of each bound operation          |
| The agent sees records through a picture    | The picture tool reads through the read gate with the authority of the turn (section 6.6)                         |
| The vocabulary grows without end            | A new kind is a change of the schema with a review. The generic blocks come first                                 |
| Boards break when a read changes            | A view has a version. A binding that no longer fits draws as a fault block and gives one "Needs me" item          |
| Fifty shops, fifty kinds of fault           | One renderer and one fault report for each block kind                                                             |
| A board costs an idle shop money            | No alarm, no poll and no sweep. The guard journey `idle-tenant-cost` runs after each phase                        |
| A screen that plays costs more than we know | Phase 1 measures one screen for 30 days before a data block joins the feed                                        |
| We build an engine that nobody uses         | Phase 1 serves a need that exists (the tablet menu). Each later phase starts with one named screen of a real shop |
| The board replaces well-made pages          | It does not. A built page stays. A board is for the screen that Pantry did not build                              |
| Two ways to describe a table                | The `table` and `cards` blocks take the vocabulary of the saved commerce view                                     |

## 12. Not in this plan

- A record type, a field or an operation that a shop defines.
- A page of the Portal that a shop replaces or removes.
- An order on a board. The order page in kiosk mode stays the order surface.
- The wall screen and the gift station of the mock of 24 December 2026. The owner parked
  them. They are examples of phases 3 and 4 and of decision 4, and they wait for the
  owner's word.
- A marketplace of boards between shops.
- A move of the board to the foundation (section 6.7).
- The checkout builder as a free canvas. Plan 170 chose options, and this plan keeps
  that.

## 13. Decisions for the owner

1. **The unit.** Recommendation: the board grows, and Pantry gets no second concept for
   a custom screen. Cost: the board stays in the Café area and carries blocks of other
   areas by id. Default: this.
2. **Phase 1 now.** Recommendation: start phase 1 with one of the four tablet concepts.
   It is useful alone, and it measures the sizes for the other phases. Default: it waits
   for the owner's word.
3. **The press on a board.** Recommendation: the five rules of section 6.3. A press on a
   board is its own way to call the gate, and the host draws the words and the card. Cost:
   a change of FND-12 before phase 4. Default: no control on a board.
4. **A board for members on a screen with no sign-in.** Recommendation: not now. It needs
   a new kind of reader in the rights model. Decide again when a real kitchen asks for
   it. Default: this.
5. **The page "Boards" in the Portal.** Recommendation: yes, one page, for a member who
   is signed in. It reverses a deferral of PRT-01 in one place. Cost: the chat reads the
   reads of a board, and not a fixed list. Default: a board plays only on a paired
   screen, and phases 3 and 4 wait.
6. **Data before code.** Recommendation: phases 1 to 5 hold no shop code, and phase 6
   opens only on the conditions of section 9. Default: this.
