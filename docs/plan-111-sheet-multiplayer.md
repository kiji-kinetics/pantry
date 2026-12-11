# Plan 111 — Multiplayer on the sheets: the Books, Costs and the recipe sheets

Status: proposed, 11 December 2026. Nothing is built. The facts are from `origin/dev`
`79b52b1bb`. This plan follows Plan 110 (the Books) and uses the multiplayer module of
FND-10.

Owner: three parts. The multiplayer module (`packages/collaboration`) gets the presence parts
of a sheet. Kitchen (`areas/kitchen`) gives its Costs presence code to the module and gets a
room for the recipe sheets. Books (`areas/books`) gets a room for the Books page.

## Goal

When two people have the same sheet open, each one sees the other at once. A pointer with a
name and a colour moves on the page, as in Figma. The cell that a person selected has a
border in the colour of that person and a small name tag under it, as in Google Sheets. A
change that one person saves shows on the page of the other with no reload. This is true for
each page that is a spreadsheet: the Books, Costs & margins and the recipe sheets.

## Economics

- **Value.** The owner and an admin close a month together, or look at the costs together,
  and do not do the same work twice or save over each other. A page with live people on it
  also sells: a person who sees the demo knows at once that the product is shared and live.
- **Shop cost.** None. The feature is a part of each plan.
- **Platform cost.** An idle shop costs $0. One hour of shared work costs less than $0.01
  (see "Cost of each tenant").
- **Build cost.** About 10 work days for phases 1 to 4. Most of the parts exist: the Costs
  page has the three things that the owner asked for, but only in Kitchen code.

## Rules

- **One implementation.** The pointer, the cell mark, the people chips and the colours of a
  person are parts of the module. No page draws its own. The Costs page moves to them in
  phase 1.
- **A person has one colour and one name on each page.** The server gives the name. The
  module gives the colour.
- **A pointer points at the same cell on each screen.** Two people have windows of different
  size and scroll to different places. A pointer that is a share of the window then points at
  a wrong cell.
- **Presence stores nothing.** No table and no document holds a pointer, a selection or a
  name. A room with no socket runs no code.
- **No pointer without company.** A page sends pointer frames only while a second person is
  in the room. A person who works alone, which is the usual case in a small shop, sends none.
- **The ledger rules do not change.** An entry never changes, and a correction is a reversal
  and a new entry (Plan 110). Multiplayer adds sight, not a second way to write.
- **Less is more.** A pointer and a name tag show only while they are useful. They hide when
  a person stops.

## Facts from the code

- **The module.** A shared document has one room in the `OrganisationActor`
  (`packages/collaboration/worker/collaboration-room.ts`). The sockets sleep: an open socket
  with no traffic costs no Actor time. A room admits 20 sockets
  (`COLLABORATION_SOCKET_LIMIT`). The set of room kinds is closed (`CollaborationRoomKind`).
- **Presence in the module.** A participant has a session id, a user id, a display name, the
  state `viewing` or `editing`, a selection of the document's own type, and a pointer. The
  server sets the identity. No table stores presence (FND-10).
- **The pointer today.** It is a position from 0 to 1 on each axis of one element
  (`setPointerSurface` of `document-client.ts`). The client sends it at most every 50 ms,
  not for a touch, and clears it after 5 s with no motion and on a scroll or a resize. The
  client sends it also when it is alone in the room.
- **Costs has all three things.** `areas/kitchen/ui/features/costs/costs-sheet-presence.tsx`
  draws the pointer with a name (`CostsMousePointerLayer`), the border and the name tag of a
  selected cell (`CellPeerOutline`), the dots on the tabs and the chips of the people. Nine
  Costs files import it. No other page can use it: it is Kitchen code with Costs types.
- **Two colour rules.** Costs has its own palette of eight colours and gives two people in a
  room different colours (`assignParticipantColors`). The text drafts have a second palette
  and take the hash of the user id only (`participantColor` of `draft-presence.tsx`), so two
  people can get the same colour.
- **The shared spreadsheet.** `SheetGrid` (`foundation/ui/sheet-grid.tsx`) knows no presence.
  Each cell control carries `data-sheet-row` and `data-sheet-col`.
- **The Books page has no room.** `workbook.tsx` reads the month through the control route
  (`useLatestRead`, `reloadOn` a local counter). A second person sees a new entry only after
  a reload or after a change of their own. An edit lives in the page until **Save changes**
  or **Post**. Only an admin and the owner open the Books (`server/control/routes/books.ts`).
- **The recipe sheets have no room.** `recipe-sheet.tsx` and `flavour-sheet.tsx` use
  `SheetGrid` with a local draft. A save makes a new revision.
- **A signal socket exists.** `SignalSocket` (`packages/collaboration/portal/signal-socket.ts`)
  serves the order queue and the chat: the server sends a signal with no content, and the
  page reads through its checked routes.
- **Agents.** A room shows an agent that edits a document, with its own colours
  (`agent-presence.ts`, `agent-cursors.tsx`). `CellPeerOutline` draws the agent's tag on a
  Costs cell.

## Design

### 1. The presence parts of a sheet (the module)

A new Portal file of the module, `packages/collaboration/portal/sheet-presence.tsx`, with its
CSS. It takes the participants of a room and the cell addresses of the page. It holds:

- `SheetPointers`: the pointers of the other people.
- `SheetCellPeers`: the border and the name tag of each selected cell.
- `SheetPeople`: the chips of the people in the room, with the sync words that Costs shows.
- `SheetTabPeers`: the dots on a tab or a sheet name.
- `participantColors`: one palette and one rule for the module. The text drafts use it too,
  so the second palette and the second hash go.

The selection of a sheet is one type for each sheet page: `{ sheet, cellKey }`, where `sheet`
is a short text and `cellKey` is the text key of the cell or null. Costs has this type today
(`CostsSheetSelection`). The code moves out of Kitchen; Costs keeps only its own words and its
tab names.

### 2. The pointer

- **Anchored to a cell.** When the pointer is over a cell, the client sends the key of the
  cell and the place inside the cell, from 0 to 1 on each axis. The receiver draws the
  pointer on the same cell of its own page. When the pointer is over no cell (a toolbar, the
  document band), the client sends the share of the surface, as today.
- **The wire.** The frame `pointer_update` gets one optional field, `anchor`: a text of at
  most 256 characters that the room does not read. The room keeps it with the position and
  sends it on. The server accepts both forms before a client sends the new one.
- **A cell that is not on the screen.** The receiver draws no pointer. The chip of the person
  stays, and a click on the chip goes to the cell of that person.
- **Motion.** A frame arrives every 50 ms. The pointer glides to each new place in about
  80 ms, so the motion is smooth and not a row of jumps. With "reduce motion", it does not
  glide.
- **The look.** An arrow in the colour of the person and a name label beside it, as Costs
  draws it today. The label flips to the left and above near an edge.
- **It hides** after 5 s with no motion, on a blur and on a lost socket. A touch sends no
  pointer. These are the module's rules today.
- **No pointer without company.** The client sends pointer frames only when the room has a
  second participant.

### 3. The selected cell

- A border of 2 px in the colour of the person, a light tint of the same colour, and a name
  tag under the cell. In the last row the tag is above the cell.
- Two people on one cell: the tag has the first name and "+1".
- The tag stays while the cell is selected. It is small: one line of 10 px text.
- A person with read access shows as a chip and a pointer, with no cell (the module's rule).
- An agent that edits a cell shows its tag and its cursor on the cell, as on Costs today.

### 4. The Books room

- **The room.** One room for the Books of an Organisation, of a new kind `books`. The
  admission check is the check of the Books routes: an admin or the owner.
- **It stores nothing.** The room has no document content. An open, a pointer, a selection
  and a close write no row. Phase 2 proves this with the idle cost journey.
- **The selection** is `{ sheet, cellKey }` with `sheet` = the month and the sheet name
  (`2026-12/journal`) and `cellKey` = the row and the column. A row is a posted entry, a row
  that waits, or a line of one of them. A new row that is not posted has no id that a second
  page knows: its person shows on the chip as "new entry", with no cell mark.
- **People in a different month or sheet** show as chips only. A click on a chip goes to
  the month, the sheet and the cell of that person.
- **A person edits an entry.** The state `editing` with the id of the entry marks the row
  for each other person: "Aiko edits this entry". **Edit** on that row is off for the others
  until the first person saves, cancels or leaves. The mark is in the memory of the room
  only. A lost socket ends it.
- **Live data.** After each write of the Books (a post, a correction, a reversal, a confirm,
  "Not for the shop", a new receipt, the setup), the Books tell the room, and the room sends
  the frame `changed` with the month and no content. Each page that shows the month reads it
  again through its checked route. A write by an agent and, later, the posting of a day
  close send the same frame.
- **A stale save.** If a person saves a change to an entry that a second person changed in
  the same moment, the engine refuses the second save (Plan 110, 1A). The page then reads
  the month again and says who changed the entry. No typed row is lost: the draft stays in
  the page.
- **Undo and redo** stay the person's own, as today.
- **The sheets that come later** (Documents, Close) get the same parts with no new server
  code, because the parts read the cell addresses of `SheetGrid`.

### 5. The recipe sheets

- One room for each recipe, of a new kind `recipe_sheet`, with the access check of the
  recipe routes. It stores nothing.
- The pointer, the cell mark and the chips as on the Books.
- The draft of a person stays the person's own. After a save, the room sends `changed`, and
  each other page shows one line: "Mina saved a new revision" with **Load it**. The page
  does not replace a draft that a person types in.

### 6. Follow a person

- A click on a chip, then **Follow**: the page goes where that person goes. It changes the
  month, the sheet or the tab and scrolls the cell of that person into view.
- A line in the colour of the person runs around the sheet, with "Following Aiko" and
  **Stop**. A scroll, a click, a key or Esc of the follower stops it.
- It is client code only. It reads the selection that the room sends already.

### 7. Text, layers and access

- Each new sentence goes into a catalogue in English and Japanese: "{name} edits this
  entry", "new entry", "Following {name}", "Stop", "{name} saved a new revision", "Load it".
- The presence parts are in the module, which is a foundation package. `SheetGrid` stays
  without presence: the parts find a cell by its `data-sheet-row` and `data-sheet-col`.
- The Books reach their room through a port of the Organisation actor, as Kitchen and Café
  reach theirs (`*-collaboration-rooms.ts`). The Books area gets
  `server/actors/books-collaboration-rooms.ts`.
- A cell key holds an entry id and a column name, and no amount and no payee. A name comes
  from the server. So a pointer or a selection carries no content of the books.
- The room checks access again as the module does today: at each sweep, and at most 10 s
  late for a pointer (`PRESENCE_ACCESS_REUSE_MS`).

## Cost of each tenant

Prices of the Workers Paid plan: $0.15 for a million Durable Object requests, with 20 socket
messages as one request, and $12.50 for a million GB-seconds of Actor time at 128 MB. Phase 1
checks these numbers against the price page.

- **An idle Organisation, 30 days: $0.** No page is open, so no socket, no sweep, no alarm
  and no write.
- **One person alone on a sheet: close to $0.** The socket sleeps. The client sends no
  pointer frame (rule "No pointer without company"). The sweep runs every 5 minutes while
  the socket is open and ends with it.
- **Two people, one hour, and both move the pointer the whole time.** 2 × 20 frames a second
  × 3,600 s = 144,000 frames = 7,200 requests = $0.0011. The Actor is awake for the hour:
  3,600 s × 0.128 GB = 461 GB-seconds = $0.0058. The sum is about $0.007, less than ¥2.
- **A shop with 10 hours of shared work a month: about $0.07.**
- **The `changed` frame of the Books**: one Actor request for each write to the ledger. A
  café with 300 entries a month: 300 requests = $0.00005. With no write, no request.
- **Row writes: none.** Presence is in the socket attachment. The Books room and the recipe
  room store no document.
- **No new alarm, cron or poll.** The sweep of the module is the only timer, and it ends
  when the last socket closes.

## Phases

Each phase ships alone and is useful alone.

1. **The parts in the module, and Costs on them.** `sheet-presence.tsx`, one colour rule,
   the anchored pointer with the new wire field, the glide, no pointer without company.
   Costs & margins uses the parts and loses its own presence file. About 3 days. It touches
   no Books file, so it can start now.
2. **The Books.** The room, the chips, the pointers, the cell marks, "edits this entry", the
   `changed` frame and the live read. About 4 days. It starts after the UI review branch of
   the Books is on dev, because both change the same files.
3. **The recipe sheets.** The room, the parts and the "new revision" line. About 2 days.
4. **Follow a person**, on the three pages. About 1 day.

Later, and only if the owner asks: shared draft cells in the Books (D1), an agent's cursor on
a Books row while its tool runs, and a second person in the demo shop.

## Proof

Each proof is a journey with two browser contexts in one room. Each journey saves a
screenshot of both pages as its artifact.

1. **The pointer lands on the same cell.** The two windows have different widths, and the
   second page is scrolled. Person A moves the pointer over a cell. Person B sees a pointer
   with the name of A on the same cell.
2. **The selected cell.** A selects a cell. B sees the border in the colour of A and the
   name tag under the cell. A viewer of Costs shows no cell.
3. **Live data in the Books.** A posts an entry. The journal of B shows it with no reload.
   A edits an entry: B sees "A edits this entry" and cannot open the edit.
4. **Access.** A member who is not an admin gets no socket of the Books room. A person whose
   admin role ends gets `access_revoked`.
5. **Idle cost.** `tests/e2e/idle-tenant-cost.test.ts`: an open, a pointer, a selection and
   a close of the Books room write no row. A person alone sends no pointer frame.
6. **Costs is the same.** The journey of the Costs sheet passes on the shared parts.
7. **Follow.** B follows A. A changes the month. The page of B shows that month and the
   cell of A. B scrolls, and the follow stops.

## Decisions for the owner

### D1 — What a second person sees of an edit in the Books

- **A. Where, not what (recommended).** The second person sees the pointer, the cell and
  "Aiko edits this entry". The numbers show after **Save changes**. This is phase 2.
- **B. Each typed character, as on Costs.** The Books then need a shared draft document, a
  second save model and rules for who posts whose rows. About 3 more weeks, and each key
  press that the room accepts is a row write.
- The default is A. The Books have two or three people at most, and an entry is a draft for
  a minute.

### D2 — Follow a person

Recommended: build it as phase 4. About 1 day, and no server cost. The default is to build
it.

### D3 — The recipe sheets in this plan

Recommended: yes, as phase 3. About 2 days. The default is yes.

## Not in this plan

| Item                                      | Reason                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| A seat for the accountant                 | Only an admin and the owner open the Books today. A role is a plan of its own. |
| Comments on a cell                        | A second feature. The agent chat and Slack carry the talk today.               |
| Pointers on the pages that are not sheets | The menu board and the workflow canvas have their own presence.                |
| A history of who looked at the Books      | Presence stores nothing.                                                       |
