# Plan 111 — Multiplayer on the sheets: the Books, Costs and the recipe sheets

Status: accepted by the owner on 11 December 2026, with the default of each decision (see
"Decisions of the owner"). Phase 1 is on `dev` (`7fdd1b5b1`, 12 December 2026), with the
pointer anchor in its first release (read only). Phase 2 (the Books) is on `dev` too
(`b19735a30`). Phases 3 (the recipe sheets) and 4 (Follow) are on `dev` too (12 December
2026). Phases 1 to 4 are released: production `pantry` `3f999bde` and `pantry-ledger`
`54bb6552` (whole `dev` `c7ed2c600`, 12 December 2026, 14:11 UTC). The second release of
the pointer anchor (`SHEET_POINTER_ANCHORS_SENT` set to true) is live too: `pantry`
`005c6fa6` (12 December 2026, 16:11 UTC), from the branch `release-pointer-anchors`. The
owner chose to release it two hours after the first release, not one day after: a rollback
of `pantry` must stop at the first release (FND-10 says why). Nothing of this plan is open.

Review fixes (14 December 2026, not released): a code review found faults in the parts of
this plan; each was checked in the code first. The fixes: cell keys on the Assets, Year and
Returns sheets (Plan 113) and on the read-only cells of the recipe sheets; cell marks only
of the people on the same sheet (a key such as `trial:cash:closing` repeats in each
month); the pointer of a viewer, who has no place, when it names a cell; the age of a
pointer on the browser's own clock; Costs pointers of the shown tab only, pointers in the
lots drawer, and a jump or a follow that opens the recipe, the drawer or the row of the
cell; no endless swap of two people who follow each other, one colour and no chip for the
tabs of one person; reads of the open ledger, of later months and of the old month of a
moved row; one job for the recipe signals of a save, a placement check before a signal, the
room's own least role in its live check, and the sockets of a room kind found by their
tag. The release switch of the anchor is gone. The journeys of `scripts/plan-111/` prove
each fix with two people.
Phase 2
measured three facts that differ from this plan; each line below gives the measured number:
the `changed` frame carries no sequence number, an open writes two rows, and a check of
access reads about five D1 statements. The facts are from `origin/dev` `79b52b1bb`. This plan follows Plan 110 (the Books)
and uses the multiplayer module of FND-10. A review by Gemini on the same day changed six
points: the room class, the sweep row, the access reads, the cell key, the release order of
the wire and the edit mark.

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
- **Build cost.** About 12 work days for phases 1 to 4. Most of the parts exist: the Costs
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
  name. A room with no socket runs no code. The one write is the sweep row of the Actor, which
  each open socket has today (see "Cost of each tenant").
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
  not for a touch, and clears it after 5 s with no motion. FND-10 says that a blur, a scroll
  and a resize clear it too, but the client has no such listener: it hears only
  `pointermove`, `pointerleave` and `pointercancel`. The client sends the pointer also when
  it is alone in the room.
- **The room class has a document.** `CollaborationRoom` restores, checks and stores a Yjs
  document, and its server messages without fields carry only a kind (`SyncSignal`). A room
  with no document and a frame with a month do not fit it as it is.
- **The sweep writes a row.** Each accepted socket schedules the sweep of the Actor
  (`scheduleSocketSweep`): one row in `hibernatable_socket_sweep`. Each sweep writes the row
  again, and the last one deletes it. The sweep runs every 90 s with two sockets in a room
  and every 5 minutes otherwise.
- **Each presence refresh reads D1.** `#refreshPresence` calls `#captureScope`, and
  `admitActorRecovery` reads the registry entry and the placement from the primary. The
  check of the placement fence (`isOrganisationExecutionActive`) reads D1 again, two times
  in one refresh. A moving pointer refreshes presence up to 20 times a second. The journey
  of phase 1 counted 494 D1 statements for 238 pointer frames before the reuse, and 22 or
  fewer after it.
- **The wire is exact.** A pointer is valid only with two keys (`isCollaborationPointer`),
  and a frame only with its exact fields (`hasExactMessageFields`). A page with an old
  bundle refuses a frame with a new field.
- **A selection means `editing`.** The client sends the state `editing` when it has a
  selection, and the room keeps a selection only in that state. So the state cannot also say
  "this person edits an entry".
- **Costs has all three things.** `areas/kitchen/ui/features/costs/costs-sheet-presence.tsx`
  draws the pointer with a name (`CostsMousePointerLayer`), the border and the name tag of a
  selected cell (`CellPeerOutline`), the dots on the tabs and the chips of the people. Nine
  Costs files import it. No other page can use it: it is Kitchen code with Costs types.
- **Two colour rules.** Costs has its own palette of eight colours and gives two people in a
  room different colours (`assignParticipantColors`). The text drafts have a second palette
  and take the hash of the user id only (`participantColor` of `draft-presence.tsx`), so two
  people can get the same colour.
- **The shared spreadsheet.** `SheetGrid` (`foundation/ui/sheet-grid.tsx`) knows no presence.
  Each cell control carries `data-sheet-row` and `data-sheet-col`. In the Books, the row is
  the index of the row on this page, not an id: a search or "Show reversed" changes it. Costs
  has a text key for each cell (`cellKey`).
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
CSS. It takes the participants of a room and the cell keys of the page. It holds:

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

**The cell key.** A page gives each cell control a text key that is the same on each screen:
`data-sheet-key`. In the Books it is the id of the entry or of the row that waits, the line
and the column. The parts find a cell by this key. The row index of `SheetGrid` stays for the
keys of the keyboard only.

**The presence room.** The module gets a second room class, `PresenceRoom`, for a page with
no shared document. It shares the socket, presence, access and sweep code of
`CollaborationRoom`, and it has no Yjs document, no sync and no storage. It can send a frame
with fields, such as `changed`. The Books and the recipe sheets use it. Costs keeps its
`CollaborationRoom`.

**The access reads.** A room keeps the admitted scope of `#captureScope` for 10 s, as it
keeps the access check of a socket today (`PRESENCE_ACCESS_REUSE_MS`). An open, a sync, an
edit, a broadcast of content and the sweep still check live. A moving pointer then reads D1 at
most two times in 10 s, not 40 times a second. Costs gets this too.

### 2. The pointer

- **Anchored to a cell.** When the pointer is over a cell, the client sends the key of the
  cell and the place inside the cell, from 0 to 1 on each axis. The receiver draws the
  pointer on the same cell of its own page. When the pointer is over no cell (a toolbar, the
  document band), the client sends the share of the surface, as today.
- **The wire.** The frame `pointer_update` and the pointer in a presence frame get one
  optional field, `anchor`: a text of at most 256 characters that the room does not read.
  The room keeps it with the position and sends it on.
- **Two releases.** A page with an old bundle refuses a pointer with a third key. So the
  first release only teaches the client and the room to accept `anchor`. The second release,
  at least one day later, starts to send it. The room sends `anchor` only to a socket whose
  client said at the open that it knows the field.
- **A cell that is not on the screen.** The receiver draws no pointer. The chip of the person
  stays, and a click on the chip goes to the cell of that person.
- **Motion.** A frame arrives every 50 ms. The pointer glides to each new place in about
  80 ms, so the motion is smooth and not a row of jumps. With "reduce motion", it does not
  glide.
- **The look.** An arrow in the colour of the person and a name label beside it, as Costs
  draws it today. The label flips to the left and above near an edge.
- **It hides** after 5 s with no motion, on a blur of the window and on a lost socket. A
  touch sends no pointer. The blur listener is new, and FND-10 gets the correct text. A
  scroll does not hide an anchored pointer: the pointer stays on its cell.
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
- **It stores nothing.** The room is a `PresenceRoom`. A pointer and a selection write no
  row. An open and a sweep write the sweep row of the Actor only. Phase 2 proves this with
  the idle cost journey.
- **The selection** is `{ sheet, cellKey }` with `sheet` = the month and the sheet name
  (`2026-12/journal`) and `cellKey` = the cell key of section 1. A row is a posted entry, a
  row that waits, or a line of one of them. A new row that is not posted has no id that a second
  page knows: its person shows on the chip as "new entry", with no cell mark.
- **People in a different month or sheet** show as chips only. A click on a chip goes to
  the month, the sheet and the cell of that person.
- **A person edits an entry.** The selection gets one more field, `editing`: the id of the
  entry or of the row that waits, or null. The row then shows a mark for each other person:
  "Aiko edits this entry". It is a warning, not a lock: **Edit** and **Confirm** stay on. A
  sleeping laptop keeps its socket for up to 90 s, and a lock would then stop the work of the
  others. The engine refuses the second of two saves (see "A stale save"). A second tab of
  the same person shows no mark.
- **Live data.** After each write of the Books (a post, a correction, a reversal, a confirm,
  "Not for the shop", a new receipt, the setup), the Books tell the room, and the room sends
  the frame `changed` with the month and no content. Built: the ledger engine has no
  sequence number of its books (its contract has none), so the frame carries the month only.
  Each page that shows the month reads it again through its checked route. A write by an
  agent and, later, the posting of a day close send the same frame.
- **No storm, no lost signal.** A page waits 300 ms after a `changed` frame and reads one
  time for all frames of that time: a day close posts up to seven entries. A page also reads
  one time after each open of the socket, so a signal that did not arrive does not leave a
  page old. Built: with no sequence number, a page reads after each group of frames; a read
  that the page starts itself, as after its own save, takes the frames that wait.
- **A stale save.** If a person saves a change to an entry that a second person changed in
  the same moment, the engine refuses the second save (Plan 110, 1A). The page then reads
  the month again and says who changed the entry. No typed row is lost: the draft stays in
  the page.
- **Undo and redo** stay the person's own, as today.
- **The sheets that come later** (Documents, Close) get the same parts with no new server
  code, when each cell has its cell key. Built (13 December 2026): the Documents sheet had
  its keys from the start. The Accounts and Close sheets got them after the release: the
  trial balance, the ledger of an account, the fixed entries, the posts of a close and the
  proof of a closed month. The place of the Accounts sheet names the open ledger
  (`2026-12/accounts/cash`), so a jump and a follow open that ledger. Built (14 December
  2026): the grids that Plan 110 added after that got their keys too, the bills to pay
  of the Accounts sheet and the statement lines of the Close sheet. The place of the
  Close sheet names the open statement (`2026-12/close/bank-1`). Until then a pointer
  on these sheets was a share of the window, and a selected cell showed no mark. A key
  carries no memo, amount or payee: a post of a close is its kind and its place among the
  posts of that kind.

### 5. The recipe sheets

- One `PresenceRoom` for each recipe, of a new kind `recipe_sheet`, with the access check of
  the recipe routes. Built: one room for the Recipes page of each Organisation, and the
  selection names the open recipe. A room for each recipe hides where the other people
  are, so Follow (phase 4) could not open their recipe, and each open and close of a
  sheet opened a socket.
- The pointer, the cell mark and the chips as on the Books.
- The draft of a person stays the person's own. After a save, the room sends `changed`, and
  each other page shows one line: "Mina saved a new revision" with **Load it**. The page
  does not replace a draft that a person types in. Built: `changed` carries the recipe and
  the user who saved it. A save on the Recipes page, a quantity save of Costs & margins
  and the agent's `recipe_save` each send it. A page reads the recipes after each reopen
  of its socket and shows the line for each recipe whose revision changed.

### 6. Follow a person

- A click on a chip, then **Follow**: the page goes where that person goes. It changes the
  month, the sheet or the tab and scrolls the cell of that person into view.
- A line in the colour of the person runs around the sheet, with "Following Aiko" and
  **Stop**. A scroll, a click, a key or Esc of the follower stops it.
- It is client code only. It reads the selection that the room sends already. Built: the
  chip opens a menu, "Go to <place>" and "Follow <name>", on the Books, Costs and the
  Recipes page (`sheet-follow.tsx` of the module). The words and Stop are at the foot of
  the window, so that they stay in view while the page moves.

### 7. Text, layers and access

- Each new sentence goes into a catalogue in English and Japanese: "{name} edits this
  entry", "new entry", "Following {name}", "Stop", "{name} saved a new revision", "Load it".
- The presence parts are in the module, which is a foundation package. `SheetGrid` stays
  without presence: the parts find a cell by its `data-sheet-key`.
- The Books reach their room through a port of the Organisation actor, as Kitchen and Café
  reach theirs (`*-collaboration-rooms.ts`). The Books area gets
  `server/actors/books-collaboration-rooms.ts`.
- A cell key holds an entry id and a column name, and no amount and no payee. A name comes
  from the server. So a pointer or a selection carries no content of the books.
- The room checks access again as the module does today: at each sweep, and at most 10 s
  late for a pointer (`PRESENCE_ACCESS_REUSE_MS`). A person whose admin role ends can thus
  see pointers and cell marks for 10 s more, and no content of the books.

## Cost of each tenant

Prices of the Workers Paid plan: $0.15 for a million Durable Object requests, with 20 socket
messages as one request, and $12.50 for a million GB-seconds of Actor time at 128 MB. Phase 1
checks these numbers against the price page.

- **An idle Organisation, 30 days: $0.** No page is open, so no socket, no sweep, no alarm
  and no write.
- **One person alone on a sheet: close to $0.** The socket sleeps. The client sends no
  pointer frame (rule "No pointer without company"). The sweep runs every 5 minutes while
  the socket is open and ends with it: 12 row writes and 12 short wakes of the Actor in an
  hour, about $0.00001.
- **Two people, one hour, and both move the pointer the whole time.** 2 × 20 frames a second
  × 3,600 s = 144,000 frames = 7,200 requests = $0.0011. The Actor is awake for the hour:
  3,600 s × 0.128 GB = 461 GB-seconds = $0.0058. The sum is about $0.007, less than ¥2.
- **A shop with 10 hours of shared work a month: about $0.07.**
- **The `changed` frame of the Books**: one Actor request for each write to the ledger. A
  café with 300 entries a month: 300 requests = $0.00005. With no write, no request. The
  route and the agent tools find the actor from their admitted scope, with no D1 read.
- **Row writes: the sweep row only.** Measured: an open writes the sweep row and sets its
  alarm, two row changes; each sweep the same. So 80 an hour with two people and 24 with
  one. At $1 for a million rows, 10 hours of shared work are 800 writes = $0.0008. Presence is in the socket attachment, and a
  `PresenceRoom` stores no document.
- **D1 reads.** With the 10 s reuse of the admitted scope, two people cost about 5,400 D1
  statements in an hour: measured, 30 in 20 s, because a check of the scope and a check of
  a socket are each about five statements. That is still under $0.0001.
  Without the reuse, as Costs runs today, a moving pointer costs up to 144,000 reads in an
  hour: still about $0.0001, but each read delays the pointer by the time of a D1 query.
- **Reads after `changed`.** Each open page reads the month one time for each group of
  writes: one Worker request, one Actor request of the ledger and no row write.
- **No new alarm, cron or poll.** The sweep of the module is the only timer, and it ends
  when the last socket closes.

## Phases

Each phase ships alone and is useful alone.

1. **The parts in the module, and Costs on them.** `sheet-presence.tsx`, one colour rule,
   the cell key, the glide, no pointer without company, the blur listener, the 10 s reuse of
   the admitted scope, and the first release of `anchor` (accept only). Costs & margins uses
   the parts and loses its own presence file. Then the second release sends `anchor`. About
   4 days. It touches no Books file, so it can start now.
2. **The Books.** `PresenceRoom` in the module, the Books room, the chips, the pointers, the
   cell keys and marks, "edits this entry", the `changed` frame and the live read. About
   5 days. It starts after the UI review branch of
   the Books is on dev, because both change the same files.
3. **The recipe sheets.** The room, the parts and the "new revision" line. About 2 days.
4. **Follow a person**, on the three pages. About 1 day.

Later, and only if the owner asks: shared draft cells in the Books (D1, option B), an agent's cursor on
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
   A edits an entry: B sees "A edits this entry". B saves a change to the same entry after
   A: the engine refuses it, and the draft of B stays in the page. A day close with seven
   entries makes one read on the page of B.
4. **Access.** A member who is not an admin gets no socket of the Books room. A person whose
   admin role ends gets `access_revoked`.
5. **Idle cost.** `tests/e2e/idle-tenant-cost.test.ts`: an open, a pointer, a selection and
   a close of the Books room write the sweep row only, and the close deletes it. A person
   alone sends no pointer frame. A minute of pointer motion reads D1 at most 36 times.
   Built: the open writes the sweep row and its alarm (two changes), and two people who move
   their pointers for 20 s run 30 D1 statements (`books-room.test.ts`), about 90 a minute.
6. **An old page stays in the room.** A page with the bundle of the first release and a page
   that sends `anchor` share a room. No socket closes, and each page draws the pointer of
   the other.
7. **Costs is the same.** The journey of the Costs sheet passes on the shared parts.
8. **Follow.** B follows A. A changes the month. The page of B shows that month and the
   cell of A. A opens the Accounts sheet: B sees her border and her pointer on the same
   cells of the trial balance. A opens the ledger of an account: the page of B opens the
   same ledger with her cell, and B's chip of A names the ledger. A selects a bill to pay
   and a line of a bank statement on the Close sheet: B sees her border on each, the
   page of B opens the same statement, and B's chip names it. B scrolls, and the follow
   stops (`scripts/plan-111/browser-follow.js`).

## Decisions of the owner

The owner decided on 11 December 2026: "let's start plan 111 with the defaults".

### D1 — What a second person sees of an edit in the Books: A

**Where, not what.** The second person sees the pointer, the cell and "Aiko edits this
entry". The numbers show after **Save changes**. This is phase 2. The Books get no shared
typing in draft cells: that needs a shared draft document, a second save model and about
3 more weeks, and the Books have two or three people at most.

### D2 — Follow a person: yes

Phase 4 builds it. It is client code only, with no server cost.

### D3 — The recipe sheets in this plan: yes

Phase 3 builds the room and the parts for the recipe sheets.

## Not in this plan

| Item                                      | Reason                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| A seat for the accountant                 | Only an admin and the owner open the Books today. A role is a plan of its own. |
| Comments on a cell                        | A second feature. The agent chat and Slack carry the talk today.               |
| Pointers on the pages that are not sheets | The menu board and the workflow canvas have their own presence.                |
| A history of who looked at the Books      | Presence stores nothing.                                                       |
