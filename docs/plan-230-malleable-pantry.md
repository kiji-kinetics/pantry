# Plan 230 — A Pantry that each bakery shapes: the board as the unit

Status: phase 1 (pages, and the designs Journal and Slip) and phase 2 (the catalogue) are live
since 1 January 2027, with the open points of section 8. Phases 3 to 6 are not started and not
approved: each one starts only with the owner's word. Section 13 has the decisions that they wait
for. What is built is in [CAFE-01](specs/areas/cafe/01-menus-boards-and-the-order-queue.md)
("Pages and tap targets") and in [FND-12](specs/foundation/12-operations.md) ("The catalogue").

Owner: the Café area owns the board document until a second area needs one (section 6.5).
The foundation owns the catalogue and the generic blocks.

## 1. Goal

No two bakeries work the same way, and Pantry has one fixed set of screens for all of them. A
bakery, or Sous Chef for it, makes the screen that fits its day, with the same rights and the
same record of each change. The unit is the board, a typed document that people and Sous Chef
already edit in a shared draft. It grows in steps: pages, data blocks, controls, and Sous Chef
as the builder. Pantry gets no second concept for a custom screen.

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

Three rules follow, and each one is a check in code:

1. **A board holds no fact.** It names a read. The renderer joins the fact at the time of
   the read, as a board does today for a price.
2. **A board holds no rule.** It names an operation. The gate decides the level, the
   rights and the card. A board cannot give a level, a role or the words of an action.
3. **A board holds no code.** The parser refuses what it does not know. Section 9 is the
   one exception, and it is a decision of its own.

## 6. The design of the open parts

### 6.1 Data blocks and controls

- **Data blocks.** A block names a read and its input, and it maps fields of the view to a
  typed form: `list`, `table`, `figure`, `status` or `cards`. The `table` and the `cards`
  take their vocabulary from the saved commerce view (filter, sorts, columns, grouping),
  so that Pantry has one way to describe a table of records. A binding is a new value
  type of an element: today an element holds only short texts.
- **Controls.** A `button` names an operation and gives each input a fixed value or a
  field of the row that it stands in. Section 6.2 says what a press does.
- An input that depends on the day or the person comes from a small closed set: `today`,
  `this_week`, `the_member`. It is a name, not a formula.
- The vocabulary stays closed. A new kind is a change of the schema, with a review, and not
  something that a shop adds.
- The publish check proves each binding of a board against the catalogue. The editor builds
  the form for a control from the input schema that the catalogue gives.

### 6.2 A press on a board

A press on a built page is the decision of the member, with no card for levels 1 to 3. This is
right for a page, because Kiji wrote it: the button says what the operation does. The author of
a board can be any member with the right to edit, or Sous Chef. So the design has five rules:

1. **A new way to call.** A press on a board reaches the gate as a person "through a
   board". The gate knows only `page`, `voice` and `agent` today. The activity line names the
   board and its release.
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

A paired menu screen never calls an operation.

### 6.3 Who reads a board

| Audience                  | Example                         | Who is the reader                     | What it can bind                           |
| ------------------------- | ------------------------------- | ------------------------------------- | ------------------------------------------ |
| Guests                    | The menu on a TV or a tablet    | The screen token, as today            | The fixed feed of today. No named read     |
| A member who is signed in | A board as a page of the Portal | That member                           | Each read and each operation of their role |
| Each member, no sign-in   | A board on the kitchen wall     | The session of a shared screen, later | Nothing until decision 4                   |

- A board states its audience. The publish check refuses each binding that the audience
  may not read, and the gate checks again at each read.
- The shared kitchen screen has a session that is no person (FND-06). It may call a short list
  of addresses, and the route of the named reads is not one of them. A board on it needs a list
  of the reads that each person in the kitchen may see. That is decision 4.

### 6.4 Where a board lives and plays

- **One page of the Portal, "Boards"**, plays a board for a member who is signed in, at
  one route with the id of the board. The set of Portal pages stays a static, typed
  record: the page is one entry of it, and the boards inside it are data.
- **This reverses a deferral.** [PRT-01](specs/surfaces/portal/01-portal.md) defers
  configurable dashboards and layout changes by an end user. Each page also has a fixed list of
  reads for the chat today, and the list of this page depends on the board. Both are decision 5.
- **Not a replacement.** A built page stays the built page. A board is the place for the screen
  that Pantry did not build.

### 6.5 The layers

- A binding is an id, and not an import. A board that names a Kitchen read imports no
  file of the Kitchen area. The gate resolves the id.
- The foundation gets the renderers of the generic blocks. The Café board uses them as it uses
  the shared UI today.
- Do not move the board to the foundation now. It is a refactor of its own: about 25,000 lines,
  and the owner of six tables changes. Do it when a second area must own a board of its own kind.

### 6.6 Sous Chef builds a board

1. A person says what they need: "a board for Saturday with each bake, its tray count and
   who does it".
2. Sous Chef reads the catalogue, picks the reads, and edits a draft with typed changes
   (level 1, with an undo).
3. Sous Chef looks at the picture and the fault report, and corrects the draft.
4. The person publishes, or Sous Chef asks to publish. The publish check proves the
   bindings and the audience.

Step 3 needs a new rule. The picture tool sends the facts of the board to a browser. For a data
block, each read runs through the read gate with the authority of the turn, and the picture
carries the label of what it shows. A read that the turn may not make draws as an empty block.

### 6.7 Changes over time, cost and limits

- **Old players.** A paired TV keeps its player page and the last feed. A release that an old
  player cannot read must not blank the screen: a board with no new part writes no new key.
- **A read that changes.** A view gets a version, and a board names the version that it was
  published against. A binding that no longer fits draws as a fault block, and the owner
  gets one item on "Needs me". No sweep runs over the boards of each Organisation.
- **Fresh data.** A data block takes the signal of its read, where the read has one, and
  the feed of the player in the other cases. It adds no poll of its own.
- **No copy of member records on a device.** A board with a data block for members keeps no
  offline copy.
- **Limits.** Each new part gets a number before it is built: bindings, and rows that a block
  draws. The state of a board has a limit of 256 KiB (CAFE-01).
- **Idle cost.** A board that nobody plays and nobody edits costs nothing. The guard journey
  `idle-tenant-cost` runs after each phase.

## 8. The phases

| Phase | Name             | What a bakery gets                                        | Needs a decision first |
| ----- | ---------------- | --------------------------------------------------------- | ---------------------- |
| 1     | Pages            | A tablet menu with pages and taps                         | Live, with open points |
| 2     | The catalogue    | Nothing to see. Sous Chef and the editor know what exists | Live, with open points |
| 3     | Data blocks      | A board in the Portal that shows records of the shop      | Decision 5 (the page)  |
| 4     | Controls         | A board in the Portal with buttons                        | Decision 3 (the press) |
| 5     | Sous Chef builds | "Make me a board for …" in the chat                       | No                     |
| 6     | Code blocks      | A block that the typed kinds cannot express               | Section 9              |

Start each phase with one named screen of a real shop.

### Phase 1 — Open points

- A look at Journal and Slip on a real tablet and in Safari.
- One chat run with a real model that makes a tablet menu.
- A setting for the centre of a photo. Without it, a wide photo whose product is not in
  the middle loses a small part of the product.
- The start Price list cuts off its last item when each section has a note and the board
  shows a second language. The fault report of the board names it (`text_cut_off`).
- A detail page for one item, as a second kind of tap target.
- The cost of one playing screen for 30 days. Measure it before a data block adds a read to the
  feed. The player reads the feed each 60 seconds.

### Phase 2 — Open points

- The words for each field of a view, in English and in Japanese.
- A filter by area.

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
- An evaluation with a real model: 30 requests for a board in English and Japanese. Two limits
  stop the phase: fewer than 90% of the boards pass the publish check, or one board binds a read
  that its audience may not read.
- Done: the chat journey of section 6.6, with a real model, one time a day at most.

### Phase 6 — Code blocks

Section 9. It does not start with this plan.

## 9. Code that Sous Chef writes

This is the only step that breaks rule 3 of section 5. CAFE-01 puts code components out of scope.

**The design, if we build it:**

- A `frame` block holds a small web page that Sous Chef wrote. It plays in a frame of its own
  origin, with its own strict content policy and no network. The payment frame is the pattern.
- It reaches Pantry only by messages that check the origin, through the catalogue. The
  host gives it the views of the reads that the board binds. The frame never holds a
  token.
- A message from a frame is not a press of a person. A frame can ask for an operation
  that the board lists, and the host then shows its own card to the member, for each
  level. The member's press on that card is the decision.
- Its source is an immutable revision. A person with the right role reviews the picture
  and approves the release.

**Why not now:** nobody has asked for a screen that the typed blocks cannot express. A parser can
prove what a typed board can do, and nobody can prove that for code. A fault in such a block is a
fault in a shop that takes money.

**Conditions to open the decision:** three real requests that phases 1 to 5 cannot
serve, and a security review of the frame design by a second party.

## 12. Not in this plan

- A record type, a field or an operation that a shop defines.
- A page of the Portal that a shop replaces or removes.
- An order on a board. The order page in kiosk mode stays the order surface.
- The wall screen and the gift station of the mock of 24 December 2026. The owner parked them.
  They wait for the owner's word.
- A marketplace of boards between shops.
- The checkout builder as a free canvas. Plan 170 chose options, and this plan keeps
  that.

## 13. Decisions for the owner

1. **The unit.** Recommendation: the board grows, and Pantry gets no second concept for
   a custom screen. Cost: the board stays in the Café area and carries blocks of other
   areas by id. Default: this.
2. **Phase 1.** Taken: it is built, with Journal and Slip.
3. **The press on a board.** Recommendation: the five rules of section 6.2. A press on a
   board is its own way to call the gate, and the host draws the words and the card. Cost:
   a change of FND-12 before phase 4. Default: no control on a board.
4. **A board for members on a screen with no sign-in.** Recommendation: not now. It needs a list
   of reads for a shared screen in the rights model. Decide again when a real kitchen asks for
   it. Default: this.
5. **The page "Boards" in the Portal.** Recommendation: yes, one page, for a member who
   is signed in. It reverses a deferral of PRT-01 in one place. Cost: the chat reads the
   reads of a board, and not a fixed list. Default: a board plays only on a paired
   screen, and phases 3 and 4 wait.
6. **Data before code.** Recommendation: phases 1 to 5 hold no shop code, and phase 6
   opens only on the conditions of section 9. Default: this.
