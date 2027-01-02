# FND-10 — Shared drafts

A shared draft is a document that several people and Sous Chef agents change at the same
time in Kiji Pantry. The multiplayer module gives each shared document one room in the
`OrganisationActor`, one sync protocol and one set of Portal parts. A document is a Yjs
document with a fixed shape. The room stores an accepted change before it confirms the
change or sends it to other people. This spec gives the module and two drafts: the
product description draft and the email draft. A change to one of these two drafts has
no effect on the business. For a description, a person reviews the draft and approves a
governed action before the product record changes. Each other shared document belongs
to the spec of its area.

## What it does

### The room of one document

- A feature defines its document with `defineSharedDoc` or `definePlainTextDoc`: the
  schema name, the roots, the size limits and a shape check. The module gives the
  checked encodings, the document base class and the sync protocol.
- The workflow canvas and the workflow draft use `defineSharedEncoding`. The module
  gives them the checked encodings and the sync protocol, and each one has its own
  document class (KIT-01, KIT-03).
- A document from the base class runs each change on a copy. The copy must pass the
  shape check before it replaces the document. A refused change leaves the accepted
  state as it was. The two other classes check a received update on a copy in the same
  way.
- A room belongs to one Organisation, one kind of document and one key, for example a
  product id. The set of kinds is closed (`CollaborationRoomKind`). A room of presence
  only has no document (see "A room of presence only"). The key comes from
  the route, after the admission checks.
- One serial queue runs the work of a room: each open, message, agent edit and sweep.
- For a `submit_update`, the room restores the document from the stored state, applies
  the update and checks the result. It stores the merged state. Then it sends
  `update_accepted` to the sender and `update_broadcast` to each other socket.
- An update that changes nothing gets `update_accepted`, with no write and no
  broadcast. A second delivery of one update is thus safe.
- The room keeps no document in memory. The Actor SQLite of the Organisation holds the
  only accepted state: one encoded Yjs state for each document.
- A browser cannot read the body of a refused WebSocket upgrade. When the room refuses
  an open, it opens a socket, sends one `failure` frame and closes it. The causes are a
  full room, a draft that cannot start, an Organisation that is not active in this
  Actor and an access that the feature refuses.
- A refusal before the room is a plain HTTP error with no socket: each admission check,
  `organisation_placement_conflict` (409) and an absent Organisation record (404). The
  two drafts of this spec also answer `access_revoked` (403) for an absent user record
  or a display name of more than 256 characters.
- A feature can also change a document on the server for a person
  (`CollaborationRoom.mutate` with the origin `control_session`). The room then checks
  the control session of the person and the operator role. A feature can add its own
  check of a participant (`participantAccess`): it lowers `edit` to `read` or refuses
  the participant. A feature can end each socket of a room with a last `failure` frame
  (`end`). The two drafts of this spec use none of these.

### Sockets that sleep

- The sockets use the hibernation API of the Actor runtime (FND-02). An open socket
  with no traffic costs no Actor time.
- The socket attachment holds all that the room knows about a participant. It has the
  route, a session id from the server, the control session id, the user and the display
  name. It also has the access at the open, the presence and the time of the last
  message. It holds no bearer token, and no table stores presence.
- The client sends `pantry.ping` every 30 s. The runtime answers `pantry.pong` and does
  not wake the Actor. On the same 30 s timer, the client treats a socket as lost when
  the last frame is more than 75 s old.
- The Organisation alarm runs the sweep of each room. The sweep closes a socket that is
  silent for more than 90 s. It checks the access of each socket again, and it ends a
  revoked socket with `access_revoked`.
- The sweep runs every 90 s while two sockets share a room, and every 5 minutes
  otherwise. With no open socket, no sweep runs.
- The room also checks access for each `sync_request` and `submit_update`, and for each
  receiver before a broadcast. A presence or pointer frame changes the state of its
  socket at once and does not wait in the queue. At most one presence refresh waits in
  the queue: it checks each socket of the room, then sends presence with the latest
  state of each socket. A person who had edit access and now has the viewer role gets
  `access_revoked`.
- A presence refresh reuses a socket's last passed check for 10 s
  (`PRESENCE_ACCESS_REUSE_MS`). A live check reads D1 for each socket, and a moving
  pointer refreshes presence up to 20 times a second. The sweep, each sync, each
  edit and each broadcast check live. So a person whose access ends gets no more content
  at once, but can see pointers and selections for up to 10 s. A wake starts with no
  reused checks.
- A presence refresh also reuses the room's last admitted scope for the same 10 s
  (Plan 111). A live admission reads the Actor registry and the placement in D1, and
  the check of the placement fence reads D1 again. With a reused scope, the room checks
  only the Actor's own record of a move (`organisationExecutionAdmissionOpen`), with no
  read of D1. So after a move of the Organisation, a page can see pointers and
  selections for up to 10 s more, and no content. A check of the scope and a check of
  a socket are each about five D1 statements. Two people who move their pointers for
  20 s cost 30 statements, about 90 a minute, not several for each frame
  (`e2e/books-room.test.ts`, `e2e/collaboration-drafts.test.ts`).
- If an access check cannot run, the room closes the socket with no failure frame. The
  client connects again and keeps its unsent changes.
- When the Organisation moves or its state is erased, the Actor closes each socket with
  code 1012 (`organisation_moved`). Each client connects again.

### Sync in the browser

- On each open and each reconnect, the client sends its state vector in a
  `sync_request`. The room answers with its state vector and the update that the client
  lacks. A client with edit access then submits the update that the room lacks.
- Both sides always exchange these updates, also when the state vectors are equal. A
  delete changes the content and can leave a state vector unchanged.
- The client keeps one update in flight. Later local changes stay in the local
  document. After the `update_accepted`, the client submits the difference.
- "Synced" means that the server accepted each change of this client. The status values
  are `connecting`, `syncing`, `synced`, `reconnecting` and `failed`.
- After a lost socket, the client connects again after 2, 4, 8 and then 10 s. Changes
  stay in the memory of the open page. A reload loses each change that the server did
  not accept.
- With changes that the server did not accept, the page shows the leave warning of the
  browser. For navigation in the Portal, a dialog asks first (`LeaveGuard` of
  `foundation/ui`). Its default is **Keep editing**.
- A `failure` frame ends the connection of a text draft. The field becomes read-only,
  the text stays on the page for a copy, and the client submits nothing more.
- A room can name a document generation in its `sync_response`. When the generation
  changes, the client drops its copy and starts again from the copy of the room. Only
  the costs sheet uses it (KIT-04).

### Presence

- A participant has a session id, a user id, a display name, the state `viewing` or
  `editing`, a selection, a pointer and the time of the last activity.
- The server sets the identity from the control session. A client cannot send a name.
  Two tabs of one person are two sessions.
- A viewer is always `viewing` and has no selection.
- A text selection is two Yjs relative positions and a direction. The positions move
  with the text when other people or agents change it.
- A pointer is a position from 0 to 1 on each axis of the draft workspace. The client
  (`pointer-tracker.ts`) sends it at most every 50 ms, and not for a touch. Alone in
  the room, the client does not measure the pointer at all. It clears
  the pointer after 5 s with no motion, when the pointer leaves the workspace, when the
  window loses the focus and on a lost socket. A text draft also clears it on a scroll
  and on a resize (`text-client.ts`); the other rooms do not.
- A client sends pointer frames only while a second participant is in the room. A
  person who works alone sends none.
- The room stamps a pointer with its own clock (`updatedAt`). The client
  (`RoomPresence`) replaces that stamp with the time when the page received the
  pointer, so the 5 s of a pointer count on the browser's own clock: a browser clock
  that is fast or slow against the room still shows each pointer for 5 s after its
  last move.
- A pointer can name what it is over: the optional `anchor`, a text of 1 to 256
  characters that the room keeps and does not read. On a sheet, it is the key of the
  cell, and the position is then a place inside that cell. A page of a bundle from
  before Plan 111 refuses a pointer with a third key. So a page that reads the anchor
  says so in its socket URL (`?pointerAnchor=1`, `collaborationSocketFeatures`), and
  the room sends a pointer with an anchor only to such a socket. To another socket, it
  sends that participant with no pointer. Today the Costs room reads the query.
- The anchor came in two releases: the first (12 December 2026) taught the pages and
  the room to read it, the second (13 December 2026) made the pages send it. The
  switch of the second release is gone (14 December 2026): each sheet page sends the
  anchor. A rollback of `pantry` to a version before the first release makes the
  Costs room close the socket of a page that sends an anchor, so roll back no further
  than the first release.
- The Portal draws a caret, a tinted selection and a name label for each other person.
  The label fades after 5 s with no activity.
- One rule gives the colours of the people in a room (`participant-colors.ts`): a hash
  of the user id selects one of eight colours, and a person whose colour is taken gets
  the next free one. The order is by user id, so each client gives the same colours,
  two people in one room have different colours, and each tab of one person has that
  person's colour. The text drafts and the sheets use this rule. The menu board has
  its own six colours (`canvas-editor.tsx`).

### The presence parts of a sheet

`sheet-presence.tsx` holds the presence parts of a page that is a spreadsheet
(Plan 111). Costs & margins (KIT-04), the Books page
([BKS-01](../areas/books/01-books.md)) and the Recipes page (the Kitchen guide) use them.

- A page gives each cell a text key that is the same on each screen, in the attribute
  `data-sheet-key`. A table cell takes it from `sheetKey` of its cell props
  (`CrmCellProps`). The selection of a sheet room is `{ sheet, cellKey }`; a room can
  add fields, as the Books add `editing`.
- A second tab of the same person shows no mark, no pointer and no chip on the page:
  it is the same person (`selfUserId`), and a page cannot follow it.
- `SheetPeople` shows a chip for each person and each agent in the room, and the words
  of the connection when they say more than "Synced". A click on the chip of a person
  with a selection goes to the place of that person. With a `SheetFollower`, the click
  opens a menu instead: "Go to <place>" and "Follow <name>".
- Follow (`sheet-follow.tsx`, Plan 111 phase 4) is client code only: it reads the
  selection that the room sends already. `SheetFollowFrame` takes the page to each new
  place of the person (the page's `go` changes the sheet, the month or the tab, then
  the cell comes into view), and draws a line in the colour of that person around the
  surface with "Following Aiko" and **Stop**. A scroll, a click or a key of the
  follower stops it, and so does the leave of the person. A class page holds a
  `SheetFollower` as a field (Costs); `useSheetRoom` holds one for a presence room.
- Two pages that follow each other would swap their sheets for ever. So when the
  person comes, within 1 s, to the sheet that the follow just left, the person follows
  this page too, and the follow stops. A move back by hand takes longer than the round
  trip of the room.
- `SheetPointers` shows the pointer of each other person: an arrow and a name label in
  the colour of the person. A pointer with an anchor shows on the cell of that key on
  this page, wherever the cell is here, and stays on it when the page scrolls or when
  the surface changes its size, as when a line shows above the sheet. If the
  page does not show the cell, a scrolled container hides it, or the sticky header,
  footer or pinned column of its table covers it, the pointer does not show. A
  pointer with no anchor shows at its share of the page surface.
- With `sheet`, `SheetPointers` shows only the pointers of the people on that sheet. A
  person with no place, such as a viewer, shows only a pointer that names a cell: the
  cell is then on this page. With `anchoredOnly`, it shows only the pointers that name
  a cell: a modal drawer above the sheet holds its own layer, because the dialog is
  above the layer of the page (the lots drawer of Costs). The layer looks at the clock
  each second only while a pointer shows.
- A pointer glides to each new place in 80 ms. With "reduce motion", it does not glide.
- `SheetCellPeerTag` and `sheetPeerCellStyle` mark a cell that another person selected:
  a border of 2 px and a light tint in the colour of the person, and a name tag. Two
  people on one cell show as the first name and "+1". An agent that edits a cell shows
  its tag and its cursor. The cell draws them itself: Costs uses these.
- `SheetCellMarks` draws the same marks over the sheet, in a layer of the surface, so
  that the sheet itself draws no presence: it finds each cell by its key, and a mark
  whose cell is not on the screen does not show. A mark covers only the part of its
  cell that the page shows, as for a pointer. `sheetSelectionMarks` makes the marks of
  the cells that the people on the same sheet selected: a key may repeat on another
  sheet, as `trial:cash:closing` does in each month. A mark of a group covers every cell whose key starts with its
  key, with a dashed line and its words above: the Books use it for "Aiko edits this
  entry".
- `sheetCellAnchor` finds the cell under the pointer for the client of each sheet
  room.
- A focused cell that leaves the page sends no `focusout`: `useSheetRoom` drops its key
  when the focus is no longer on the surface.
- `SheetTabPeers` shows the dots of the people on a tab.

### A room of presence only

A page with no shared document can still show its people to each other: the Books page and
the Recipes page (Plan 111). `PresenceRoom` (`worker/presence-room.ts`) is such a room. It
has no document, no sync and no storage. Each page has one room for each Organisation. A
room for each recipe would hide where the other people are, so Follow could not open
their recipe.

- `RoomSockets` (`worker/room-sockets.ts`) is the part that both kinds of room share:
  the open, the queue, the access checks and their reuse, the pointer and the selection
  of each socket, the sweep, the refusals and the end of the room. `CollaborationRoom`
  adds the document, the sync and the agents to it; `PresenceRoom` adds the join and
  the events.
- A client sends `join` after each open of its socket. The room checks the access live
  and answers `joined` with the session id and the access. Then the client sends its
  selection and its pointer, as in a document room.
- An event of the page goes to each socket of the room whose access still holds,
  checked as for presence: at most 10 s late. After the checks, the room checks that
  the Organisation still runs on this actor before it sends. One job of the room sends
  a batch of events, as the recipes of one save. An event carries no content: a page
  reads the content through its checked routes. The Books send `changed` with a month;
  the recipes send `changed` with a recipe and the person who saved it. The send is
  `RoomSockets.signal`, which a document room uses too: `CollaborationRoom.signal` sends
  a signal of its sync protocol (a server kind with no fields), such as `changed` of
  the Costs sheet. A page of an older bundle refuses a kind that it does not know and
  reconnects, so a `DocumentClient` with a `signal` callback says so in its socket URL
  (`?signals=1`, `collaborationSocketFeatures`), and `CollaborationRoom.signal` sends
  only to such a socket. The presence rooms' events go to each socket, as every
  bundle reads them. The `DocumentClient` gives such a frame to its `signal`
  callback, and a page waits for more frames with `ChangedFrames`
  (`portal/changed-frames.ts`) before it reads once.
- A feature names the room's protocol with `createPresenceProtocol`
  (`src/presence-protocol.ts`): its version, its frame limit, its selection check and
  the fields of each event. The presence frames are the same as in the sync protocol
  (`src/presence-frames.ts`).
- `OrganisationRooms` (`worker/organisation-rooms.ts`) holds the rooms of one kind with
  one room for each Organisation, such as the Costs sheet and the Books. It builds a
  room at its first use, drops it when its last socket closed, and opens a socket with
  the person's name from D1. `openRoom` gives the room only when a page of the
  Organisation has a socket open, so a signal to an idle Organisation builds nothing.
- `PresenceRooms` (in `worker/presence-room.ts`) is the presence rooms of one page in
  the Organisation actor. A feature gives its kind, its protocol, the path of its
  socket and the least role that joins, and an optional check of its own (the Books
  refuse each role but an admin and the owner). The live check of each socket checks
  that least role again. It gives the actor the socket route and `send`, which builds
  no room when no page is open.
- Each socket of a room carries the tag of its room and the tag of its kind
  (`room-kind:<kind>`). `openRoomSockets` finds the sockets of one kind by that tag,
  not by a read of every socket of the actor. A deploy closes each socket, so each
  open socket has both tags.
- On the Worker's side (`worker/room-signal.ts`), `forwardRoomSocket` checks the role
  and the origin of a socket and sends it to the actor, and `signalRoomPages` tells the
  actor of a change: with the admitted scope of the change it reads no D1, and a
  failure is traced and changes nothing.
- In the Portal, `PresenceClient` (`portal/presence-client.ts`) is the client of such a
  room. It and the document client share `RoomPresence` (in `document-client.ts`): the
  socket, the pointer tracker and the people of the room. A sheet page uses it through
  `useSheetRoom` (`portal/sheet-room.tsx`): the page says where the person is, how to
  go to the place of another person, and what an event means; the hook follows the
  focused cell, and `SheetRoomPeople` and `SheetRoomLayer` draw the chips, the
  pointers, the cell marks and the line of a follow.
- The idle cost: an open writes the sweep row and sets its alarm, a pointer and a
  selection write no row, and the sweep after the last close deletes the row and arms
  no alarm (`e2e/idle-tenant-cost.test.ts`).

### Agents in a room

- An agent edit goes through the same room and the same stored state as the change of a
  person (`CollaborationRoom.mutate`).
- The room admits the edit only for a current member with a role above viewer, who is
  the requester of the turn. The Organisation must be active in this Actor, the turn
  must still be authorized and the deadline must not be past.
- After the write and the broadcast, the room checks the Organisation, the turn and the
  deadline again. If a check fails then, the change stays stored and the room returns
  `stored_access_ended` with no document content. Each agent edit tool (the description,
  reply, menu, menu board, costs and canvas tools) then returns
  `{kind: "stored_access_ended", result}` (`storedAccessEnded`). The result tells the
  agent that the edit is saved and holds no text of the draft. A retry meets the
  admission and is refused, so the tool descriptions tell the agent not to read the
  draft again. When the turn's own authority ended too, such as a lost membership, the
  turn stops at its next step and the thread says that the request could not complete.
  A person's own server change answers 403.
- One transaction of Actor storage holds the change and its receipt. The receipt key is
  the Session, the turn and the tool operation. For 7 days, the same operation again
  returns the first result and changes nothing. After that, it runs as a new edit. The
  same key with other input fails with `operation_conflict`.
- A text edit replaces one exact passage that occurs one time. A passage that is absent
  or occurs more than one time fails with `passage_conflict`, and the agent reads the
  draft again. An empty `oldText` is correct only for an empty text. No tool replaces a
  full document.
- While an edit runs, each participant sees the agent: its name, the operation and the
  target (`CollaborationAgentActivity`). The name comes from the agent definition of
  the Case assignment. The default is "Sous Chef". After an accepted edit, the label
  stays on the target for 5 s.
- The agent label is in memory only and grants nothing. The room shows no pointer
  travel and no click that did not occur.
- A canvas room adds an action, a colour and a preview of an edit to this activity
  (CAFE-01).

### The change of an operation and its undo

- An operation (FND-12) changes a draft through the same room and the same stored state
  (`CollaborationRoom.mutate`), with the origin `operation`. Its gate checked the role,
  the information flow and the decision. The room admits the change for a current member
  with a role above viewer, and checks the Organisation before and after the write. When
  an agent made the call, each participant sees that agent on the target: the gate gives
  the step the agent of its turn, with its name and, on a canvas, its colour. A step that
  the server runs after an allow has no turn, so it shows the name of the default agent.
- The room keeps a record of each change that writes (`worker/draft-edits.ts`, the table
  `collaboration_draft_edit` for each draft kind): the id
  (`edit_` and 32 hex characters, from the key of the call), the digest of the input, the
  document before the change, the Yjs update of the change, the revision after it, the
  person and the time. One transaction of Actor storage holds the change and its record.
- The undo of a change is `undo(before, edit)` of the document base class
  (`src/shared-doc.ts`). A replay document gets the state before the change and then the
  change, which a Yjs undo manager records. The replay then gets the state of today, and
  the manager undoes the change there. The result is one update for the document of
  today, which passes the shape check on a copy first.
- The undo takes back each value that the change added, changed or removed, with the
  parts below it. Each later change of a person stays. Where a person changed the same
  value after the change, the value of the person stays, and an undo that finds nothing
  to take back writes nothing.
- A change is taken back one time: its record names the record of its undo, and a second
  undo has the first answer. An undo is a change with a record of its own, so the undo of
  an undo is the change again.
- A change whose value the draft has already writes nothing. When the draft still has
  the revision that the first call with the same input left, the answer names the record
  of that call.
- A draft keeps its 20 newest records, for 7 days. The write of a new record deletes the
  older ones. No alarm runs, so a draft that nobody changes writes nothing.
- A draft can take several changes as one: the room makes each of them on the document
  and stores one update, so one record takes all of them back.
- A room that writes a document again with no history deletes the records of that
  document, because an undo needs the history of its change. The production plan and the
  costs sheet do this: when no page has the draft open and its history is past a size
  (32 KiB for a plan, 48 KiB for the sheet), the room writes the same content into a new
  document.
- The menu draft and the menu boards have these operations (CAFE-01), and so does the
  production plan of a location: `production_plan.edit` sets the planned quantity of 1
  to 20 production requests that wait for acceptance, and `production_plan.edit_undo`
  takes one such call back. The operation reads each request from the commerce engine
  first: a request that does not wait at the location, and a part of a piece, are
  refused with the place of the change in the list. An accepted request has no line, so
  an undo leaves it as it is. The plan is a draft: its requests still wait for the
  kitchen after an edit. The answer of an edit tells the agent so, and that
  `production_plan_accept` accepts them on a card of the person (FND-12, `next`). A call
  that gives each request the quantity that it has now makes no card and writes nothing.
  Its answer has `changed: false` and the earlier edit with the same quantities, or null.
- The gate runs a step again with the key of its first run when that run had no certain
  end (FND-12). The first run wrote a record with the id of that key, so the second run
  writes nothing and has the answer of the first, also when a person changed the draft
  in between. The menu draft, the production plan, the costs sheet, the email draft and
  the description draft have this rule.
- The email draft has the operations too (INB-01): `email_draft.edit` replaces 1 to 20
  exact, unique passages of the subject, the preview text and the body, and
  `email_draft.edit_undo` takes one such call back. The older receipts of an agent edit
  (`email_draft_operation`) are gone: the record of a change answers a repeated call.
- The description draft of a product has them too: `product_description_draft.edit`
  replaces 1 to 20 exact, unique passages of the draft of one product, and
  `product_description_draft.edit_undo` takes one such call back. An edit starts the
  draft from the description of the product if none exists. The older receipts of an
  agent edit (`product_description_draft_operation`) are gone. A passage that the draft
  does not hold is a refusal that says that nothing changed; the older tool gave the
  agent no certain end for it.
- The reply draft of a Gmail reply keeps the older path. Its edit records the sources
  that the chat read on the reply, with a capability for one mailbox, and the gate has
  no such step yet (Plan 200, wave 4).
- The costs sheet has them too (KIT-04): `costs_sheet.edit` sets or clears 1 to 100 draft
  cells, and `costs_sheet.edit_undo` takes one such call back. A pull of a linked Google
  Sheet keeps the older path of an agent edit.
- An agent needs no shared conversation to change a plan. Before, an owner or an admin
  shared a Slack thread or a Project chat with the plan of a location. The gate now asks
  the person of a private chat on one card, as for each draft that each member reads.

### The product description draft

- Each product of the commerce engine has at most one description draft in an
  Organisation. The commerce system of the Organisation must be `builtin_commerce`.
- The draft is one plain text of at most 10,000 UTF-16 code units, in the `Y.Text` root
  `description`. A line end is `\n`. A format, an embed or a second root fails the
  shape check.
- The product detail in the Commerce area has the section **Description draft** and the
  button **Edit description draft**. The button is off while the product record is not
  current. The Portal loads the editor as a separate chunk.
- The first open of the socket creates the draft from the current product description
  and records that product revision. Each role does this, also a viewer. An edit of
  the operation also starts a draft that does not exist. A later open restores the stored draft and
  never starts it again from the product.
- The room reads the product from the catalog of the commerce engine
  (`readMerchantCatalog`), never from the read copy. If the engine does not answer, the
  open fails with `source_unavailable`. The room never makes an empty draft in its
  place. A published description thus shows its new revision at once.
- The room reads the product again for each `sync_request` and for each change of an
  operation. A
  reconnect thus fails with `source_unavailable` while no source answers. A product
  that the shop does not have also shows on the socket as `source_unavailable`.
- The read of the current product (`GET …/description-draft`) asks the commerce engine.
  It answers 503 `source_unavailable` while no source answers, and 404
  `product_not_found` when the shop answered and has no such product.
- The page shows the current product description beside the draft, the character
  count, the sync status and the participants. It has no Save button.
- When the product revision differs from the revision at the start of the draft, the
  page shows a warning. The draft stays as it is.

### Review and apply of a description

- **Review draft** is available when the draft is synced, the person has edit access
  and the current product is loaded. The page then freezes the draft text and the
  product revision, and shows them beside the current product description.
- A later change to the shared draft does not change the frozen text. The page says
  that the draft changed after the review.
- **Send for approval** proposes the governed commerce action
  `update_product_description` with the product id, the frozen revision and the frozen
  text. The Portal offers it to an owner or an admin. The approval, the apply and the
  receipt belong to the commerce action path (COM-05).
- The action names the frozen revision as the expected product revision. If the send
  fails, the page loads the product again, keeps the frozen review and shows **Try
  again**. **Try again** sends the same frozen text with the same revision. **Review
  current text again** makes a new review. If a permission is missing, the permission
  prompt shows (FND-06).
- The apply sends one `updateProductDescription` command to the commerce engine, with
  the expected product revision and the description (COM-05). It does not change or
  reset the shared draft: only `product-description-draft.ts` writes the draft tables.
- An agent proposes the same action with `commerce_propose_action`, with the full text
  from its last draft read.

### The email draft

- An Organisation has one email draft (`singleton_id = 'active'`). It has three plain
  texts: `subject`, `preview` and `body`. It has no recipients, no schedule and no send.
- The draft has a revision, which increases by 1 with each stored change. A read
  returns the document id, the revision, the time of the read and the three texts.
  Before the draft starts, a read returns `not_started` with revision 0 and no texts.
- The first open of the socket creates an empty draft at revision 1. Each role does
  this, also a viewer.
- An agent edit names a field, a passage, the new text and `expectedRevision`. A
  revision that is not current fails with `revision_conflict`. Revision 0 with an empty
  passage starts the draft, only while no draft exists.
- An operator freezes a review snapshot through the review route. Pantry stores the
  snapshot with its revision. A review gives no approval and no right to send. Before
  the draft starts, the route answers `email_draft_not_started` (409).
- The agent tools read and change the email draft only in the Slack thread that an
  owner or an admin connected to it.

## Contracts

- **Packages.** `packages/collaboration` (`@kiji-kinetics/collaboration`) is the module:
  `shared-doc.ts`, `plain-text-doc.ts`, `yjs-encoding.ts`, `sync-protocol.ts`,
  `wire.ts`, `text-selection.ts`, `text-collaboration.ts`, `plain-text.ts` and
  `agent-presence.ts`. Each document has its own package, but the workflow canvas and
  the workflow draft share one package. All of them pin `yjs` 13.6.32 and the V1
  update encoding.
- **Module source.** Also `presence-frames.ts` (the presence frames of each room) and
  `presence-protocol.ts` (the protocol of a room of presence only).
- **Server.** In `packages/collaboration/worker/`: `room-sockets.ts` (the sockets and
  the presence of a room), `collaboration-room.ts` (the room of a document),
  `presence-room.ts` (a room of presence only), `organisation-rooms.ts` (one room for
  each Organisation), `room-signal.ts` (the Worker's side of a room of presence only),
  `collaboration-room-dispatch.ts` (the route and socket dispatch),
  `collaboration-agent.ts` (the agent name), `draft-edits.ts` (the records of the
  changes of operations) and `collaboration-slack-thread.ts` (the Slack thread link). `commerce-collaboration-rooms.ts` and
  `inbox-collaboration-rooms.ts` join the two drafts of this spec to the dispatch.
  `product-description-draft.ts` and `email-draft.ts` hold their storage and rules.
- **Portal.** `packages/collaboration/portal/`: `document-client.ts`,
  `presence-client.ts`, `text-client.ts`, `socket-liveness.ts`, `pointer-tracker.ts`,
  `participant-colors.ts`, `draft-presence.tsx`, `sheet-presence.tsx`, `sheet-room.tsx`,
  `sheet-follow.tsx` and `agent-cursors.tsx`. The description editor and its Slack thread control
  (`slack-thread-control.tsx`, with its requests in `requests.ts`) are in
  `areas/commerce/ui/features/commerce/description-draft/`.
- **Layers.** In `scripts/layers.json`, the module is `foundation/collaboration`:
  `packages/collaboration`, `collaboration-room.ts`, `collaboration-room-dispatch.ts`,
  `collaboration-agent.ts`, `collaboration-slack-thread.ts` and the Portal folder
  `features/collaboration/`. The code of the description draft is in `areas/commerce`.
  The code of the email draft is in `areas/inbox`.
- **D1.** None. All draft state is in the Actor SQLite of the `OrganisationActor`. Its
  class is `OrganisationDO` (FND-02).
- **Events.** None. The room writes the trace `collaboration.socket_refused` for a
  frame that it refuses.

| Room kind             | Package                                   | Schema                        | Protocol                      | Owner                    |
| --------------------- | ----------------------------------------- | ----------------------------- | ----------------------------- | ------------------------ |
| `product_description` | `@kiji-kinetics/product-description-crdt` | `product_description_crdt.v1` | `product_description_sync.v2` | This spec                |
| `email_draft`         | `@kiji-kinetics/email-draft-crdt`         | `email_draft_crdt.v1`         | `email_draft_sync.v2`         | This spec                |
| `mail_reply_draft`    | `@kiji-kinetics/mail-reply-crdt`          | `mail_reply_crdt.v1`          | `mail_reply_sync.v1`          | INB-01                   |
| `menu_draft`          | `@kiji-kinetics/menu-draft-crdt`          | `menu_draft_crdt.v2`          | `menu_draft_sync.v3`          | CAFE-01                  |
| `menu_board`          | `@kiji-kinetics/menu-board-crdt`          | `menu_board_crdt.v1`          | `menu_board_sync.v1`          | CAFE-01                  |
| `production_plan`     | `@kiji-kinetics/production-plan-crdt`     | `production_plan_crdt.v1`     | `production_plan_sync.v1`     | Plan 40D, in the archive |
| `costs_sheet`         | `@kiji-kinetics/costs-sheet-crdt`         | `costs_sheet_crdt.v1`         | `costs_sheet_sync.v1`         | KIT-04                   |
| `workflow_canvas`     | `@kiji-kinetics/workflow-canvas-crdt`     | `workflow_canvas_crdt.v1`     | `workflow_canvas_sync.v2`     | KIT-01                   |
| `workflow_draft`      | `@kiji-kinetics/workflow-canvas-crdt`     | `workflow_canvas_crdt.v2`     | `workflow_draft_sync.v1`      | KIT-03                   |
| `books`               | `@kiji-kinetics/area-books-contract`      | None: presence only           | `books_room.v1`               | BKS-01                   |
| `recipe_sheet`        | `@kiji-kinetics/area-kitchen-contract`    | None: presence only           | `recipe_sheet_room.v1`        | The Kitchen guide        |

The sync protocol has nine message kinds by default. A frame is JSON with
`protocolVersion`, `kind` and the exact fields of its kind. Bytes are base64url. Another
field or another version fails with `invalid_message`.

| From   | Kind               | Fields                                                                                        |
| ------ | ------------------ | --------------------------------------------------------------------------------------------- |
| Client | `sync_request`     | `stateVector`                                                                                 |
| Client | `submit_update`    | `updateId` (1 to 64 of `A-Z a-z 0-9 _ -`), `update`                                           |
| Client | `presence_update`  | `state`, `selection`                                                                          |
| Client | `pointer_update`   | `position` (`x`, `y`) or null; with a position, optionally `anchor`                           |
| Server | `sync_response`    | `serverStateVector`, `missingUpdate`, the room fields, `access` (`read`, `edit`), `sessionId` |
| Server | `update_accepted`  | `updateId`                                                                                    |
| Server | `update_broadcast` | `update`                                                                                      |
| Server | `presence_changed` | `participants`, `agents`                                                                      |
| Server | `failure`          | `code`                                                                                        |

- The room fields of a `sync_response` are `documentRevision` by default. The product
  description room sends `initializedFromProductRevision` and `currentProductRevision`.
- A package can add fields to `sync_response`, `update_accepted`, `update_broadcast`
  and `presence_changed`. It can also add server kinds with no fields. The workflow
  canvas adds `lastChange` and the kind `chat_changed` (KIT-01). The workflow draft
  sends no `agents` and adds the kind `revision_changed` (KIT-03).
- A room of presence only has five kinds: from the client `join` (no field),
  `presence_update` and `pointer_update`; from the server `joined` (`sessionId`,
  `access`), `presence_changed` (`participants`) and `failure` (`code`: one of the
  first four codes below). Its protocol adds its events, each with its own fields. The
  Books add `changed` (`month`: `YYYY-MM` or null). The recipe room adds `changed`
  (`recipeId`, and `by`: the user who saved, or null).
- Failure codes of each room: `invalid_message`, `access_revoked`,
  `storage_unavailable`, `room_full`, `invalid_state`, `invalid_update`,
  `invalid_state_vector`, `update_too_large`, `state_too_large` and
  `state_vector_too_large`. A text document adds `invalid_document_shape`.
- The description adds `description_too_long` and `source_unavailable`. The email draft
  adds `field_too_long` and `draft_too_long`.

The routes are under `/v1/control/organisations/:id`. A socket must come from the exact
Portal origin (`PANTRY_PUBLIC_ORIGIN`). The role "Admin" includes the owner.

| Route                                                           | Method                 | Role     | Purpose                                                                        |
| --------------------------------------------------------------- | ---------------------- | -------- | ------------------------------------------------------------------------------ |
| `/commerce/products/:productId/description-draft`               | `GET`                  | Viewer   | The product from the commerce engine, and the draft: `not_started` or `active` |
| `/commerce/products/:productId/description-draft/socket`        | `GET`                  | Viewer   | The room socket                                                                |
| `/commerce/products/:productId/description-draft/shared-thread` | `GET`, `PUT`, `DELETE` | Admin    | Read, connect or disconnect one Slack thread                                   |
| `/collaboration/email-draft`                                    | `GET`                  | Viewer   | The email draft and its revision                                               |
| `/collaboration/email-draft/socket`                             | `GET`                  | Viewer   | The room socket                                                                |
| `/collaboration/email-draft/review`                             | `POST`                 | Operator | Freeze a review snapshot                                                       |
| `/collaboration/email-draft/shared-thread`                      | `GET`, `PUT`, `DELETE` | Admin    | Read, connect or disconnect one Slack thread                                   |

- A `PUT` or a `DELETE` of a shared thread and the review `POST` are mutations. They
  need the Portal origin and the CSRF header (FND-06).
- The body of a `PUT` is `threadUrl`. The link must be
  `https://<workspace>.slack.com/archives/C…/p<16 digits>`. Another form answers
  `draft_thread_link_invalid` (422). A thread that Pantry cannot find in the
  Organisation answers `draft_thread_unavailable` (409). A connect for a description
  also fails with 409 if the product source does not answer.
- A draft `GET` answers 503 with the failure code if the draft cannot be read. For a
  description, this includes a product source that does not answer.

| Actor SQLite table                 | Holds                                                                                                                                                                                                                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product_description_draft`        | One row for each product: `schema_version`, `encoded_state`, `initialized_from_product_revision`, `revision` (it rises with each stored change; a draft from before has none and counts as 1), `updated_by_app_user` and the times |
| `product_description_draft_thread` | The connected Slack thread of a product: the Case, the Slack account, the channel, the link, `approved_by` and the state `shared` or `revoked`                                                                                     |
| `email_draft`                      | The one row: `schema_version`, `encoded_state`, `revision`, `updated_by_app_user` and the times                                                                                                                                    |
| `email_draft_review`               | The latest frozen review: the revision, the three texts, the person and the time                                                                                                                                                   |
| `collaboration_draft_edit`         | The record of each change that an operation made, for each draft kind: the document before, the update, the input digest, the person, the time                                                                                     |
| `email_draft_thread`               | The connected Slack thread, as for a product                                                                                                                                                                                       |

`hibernatable_socket_sweep` holds the time of the next sweep (FND-02).

| Agent tool                            | A turn offers it with                     | Effect    | What it does                                                                                                                                                                                                                           |
| ------------------------------------- | ----------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product_description_draft_read`      | `commerce.entity_plane.context`           | Read      | Returns the product and the saved draft. It makes no draft. `productId: null` reads the draft that is connected to the Slack thread of the turn. It fails if the thread has no connected draft, or the drafts of more than one product |
| `product_description_draft_edit`      | `commerce.product_description_draft.edit` | Operation | The operation `product_description_draft.edit`: 1 to 20 exact passages of one request for one product, each replaced or none. It starts the draft if none exists                                                                       |
| `product_description_draft_edit_undo` | `commerce.product_description_draft.edit` | Operation | The operation `product_description_draft.edit_undo`: takes one such call back                                                                                                                                                          |
| `email_draft_read`                    | `marketing.email_draft.edit`              | Read      | Returns the email draft and its revision                                                                                                                                                                                               |
| `email_draft_edit`                    | `marketing.email_draft.edit`              | Operation | The operation `email_draft.edit`: 1 to 20 exact passages of one request, each replaced or none                                                                                                                                         |
| `email_draft_edit_undo`               | `marketing.email_draft.edit`              | Operation | The operation `email_draft.edit_undo`: takes one such call back                                                                                                                                                                        |

The read tools are in `areas/commerce/server/agent-tools/commerce/description-draft.ts`
and `agent-tools/channels/email-draft.ts`, the operations in
`areas/commerce/server/operations/description-draft.ts` and
`areas/inbox/server/operations/email-draft.ts`, and Code Mode can call them. The two edit
capabilities are in `foundation/authority/authorization/capability-catalogue.ts`. A new
Organisation has both switched off. An agent can ask for each one in the permission
prompt (`PERMISSION_REQUESTABLE`).

## Rules and limits

| Action                                         | Viewer | Operator | Admin and owner | Agent                                                    |
| ---------------------------------------------- | ------ | -------- | --------------- | -------------------------------------------------------- |
| Read a draft and see presence                  | Yes    | Yes      | Yes             | The read tool                                            |
| Change a draft                                 | No     | Yes      | Yes             | The edit tool, for a person who is an operator or higher |
| Freeze an email review snapshot                | No     | Yes      | Yes             | No                                                       |
| Send a description for approval, in the Portal | No     | No       | Yes             | `commerce_propose_action`                                |
| Connect or disconnect a Slack thread           | No     | No       | Yes             | No                                                       |
| Change a product record with a draft change    | No     | No       | No              | No                                                       |

| Limit                                                           | Value                                                                                                           | Constant                                                                                  |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Description text                                                | 10,000 UTF-16 code units                                                                                        | `DESCRIPTION_LIMIT`                                                                       |
| Description update, state, state vector                         | 256 KiB, 256 KiB, 16 KiB                                                                                        | `UPDATE_LIMIT`, `STATE_LIMIT`, `STATE_VECTOR_LIMIT`                                       |
| Email subject, preview, body, all three                         | 200, 300, 50,000, 50,500                                                                                        | `EMAIL_SUBJECT_LIMIT`, `EMAIL_PREVIEW_LIMIT`, `EMAIL_BODY_LIMIT`, `EMAIL_AGGREGATE_LIMIT` |
| Email update, state, state vector                               | 512 KiB, 512 KiB, 64 KiB                                                                                        | `EMAIL_UPDATE_LIMIT`, `EMAIL_STATE_LIMIT`, `EMAIL_STATE_VECTOR_LIMIT`                     |
| One socket frame                                                | 384 KiB; the email draft 787,460 bytes and the mail reply 547,160 bytes, so that the sync of a whole state fits | `COLLABORATION_FRAME_LIMIT`; `snapshotFrameLimit` in each `protocol.ts`                   |
| Sockets in one room (`room_full`); agent operations in one room | 20; 20                                                                                                          | `COLLABORATION_SOCKET_LIMIT`                                                              |
| Sync and update messages of one socket that wait in the queue   | 8                                                                                                               | A number in `CollaborationRoom.receive`                                                   |
| Socket attachment                                               | 16,384 bytes                                                                                                    | `ATTACHMENT_LIMIT_BYTES`                                                                  |
| Client ping; lost socket                                        | 30 s; 75 s                                                                                                      | `COLLABORATION_PING_INTERVAL_MS`, `COLLABORATION_PONG_TIMEOUT_MS`                         |
| Silent socket; sweep                                            | 90 s; 300 s                                                                                                     | `SOCKET_SILENCE_LIMIT_MS`, `SOCKET_SWEEP_INTERVAL_MS`                                     |
| Pointer idle; caret label idle                                  | 5 s; 5 s                                                                                                        | `COLLABORATION_POINTER_IDLE_MS`, `IDLE_AFTER_MS`                                          |
| Agent label after an edit                                       | 5 s                                                                                                             | `AGENT_ACTIVITY_HOLD_MS`                                                                  |
| Preview of an agent edit: life, new admission                   | 6 s, 2 s                                                                                                        | `AGENT_PREVIEW_LIFETIME_MS`, `AGENT_PREVIEW_ADMISSION_MS`                                 |
| Product projection as the draft source                          | 15 minutes                                                                                                      | `COMMERCE_PROJECTION_STALE_AFTER_MS`                                                      |
| Agent edit                                                      | The turn lease, or 30 s if that is sooner. In a Code Mode script: the deadline of the script                    | `CODE_MODE_PILOT_BUDGET.maxDurationMs`                                                    |
| Receipt of an agent edit                                        | 7 days                                                                                                          | `AGENT_EDIT_RECEIPT_RETENTION_MS`                                                         |
| Records of the changes of operations in one draft; their life   | 20; 7 days                                                                                                      | `KEPT_DRAFT_EDITS`, `AGENT_EDIT_RECEIPT_RETENTION_MS`                                     |
| The change of an operation in the room                          | 30 s                                                                                                            | `OPERATION_EDIT_MS`                                                                       |

- The limits are constants, not Organisation settings. A document that reaches a limit
  fails with its code, for example `state_too_large`. No code resets or compacts a
  description draft or an email draft. The costs sheet room has a reset route and a
  compaction (KIT-04).
- **Retention.** The write of a new receipt deletes each receipt that is older than 7
  days, and a new email review deletes the review before it. No alarm runs, so a draft
  that nobody edits writes nothing. No code deletes a draft. It stays in the Actor
  storage of the Organisation until that storage is erased (FND-02).
- **Identity.** A Yjs client id and a Yjs clock give no identity, right or author. The
  control session gives them. A stored change names the user who made it. An agent edit
  names the person who asked.
- **No business effect.** An open, a change, a sync or a presence frame makes no Case
  proposal, no approval, no action ledger record, no engine command and no provider
  request.
- **Agent read.** The description read needs a read grant for the product. The room result enters the turn as a commerce observation with its
  label. A refused product read can start a permission request (FND-06). A permission
  request for the description edit capability also asks for the read of product
  records.
- **Agent edit.** A change of a draft is an operation whose content each member reads
  (FND-12). If each role may read what the turn read, the change runs at once. If not,
  the person who asked allows one card, and the server then makes the change. A card
  in a Slack thread shows no text of the draft and opens the Portal. A description
  change needs no connected thread; the description read with no product id needs it.
  The email draft read always needs the connected thread: it checks the turn and the
  thread link before it reads the label.
- **Slack thread link.** The link must be a thread of a Slack channel of the
  Organisation, and the Case of that thread must exist. One draft has one connected
  thread. The link counts only while the person who made it is an owner or an admin.
- **Outside text.** After a turn reads text that a person outside the Organisation
  wrote, an email draft edit passes and a description draft edit asks (FND-07).
- **Request authority.** A change of a draft is a step of the gate: it needs a current
  member with the role of the operation, and a run with no person makes a decision for
  the people with that role (FND-12). The email draft read works only for
  `shared_conversation`.
- **Plain text.** A text draft holds no markup. The Portal shows it as text.

Out of scope: rich text, HTML, Markdown rules and media in a text draft; comments,
history, named versions and tracked changes in a text draft; product fields other than
the description; public API writes to a draft; peer-to-peer,
desktop and file sync (ENG-01 keeps that decision).

Boundaries:

- **FND-02** owns the hibernation helpers, the socket sweep and the alarm. **FND-01**
  owns the placement check that each room step makes.
- **FND-06** owns roles, capability policy, the permission request and the approval
  prompt. **FND-07** owns the labels and the exit check. **FND-09** owns the tool
  catalogue.
- **COM-05** owns the governed commerce action and its receipt. **COM-02** owns the
  commerce engine that applies the description.
- **CAFE-01** owns menu drafts, boards and agent previews. **INB-01** owns mail reply
  drafts. **KIT-01**, **KIT-03** and **KIT-04** own the canvas, the workflow draft and
  the costs sheet.
- Plan 40C also records the information-flow rules of the Slack message draft
  (`slack_message_propose`, the table `slack_message_proposal`) and of
  `request_permission`. They are not shared drafts. FND-06 owns the permission request.
  The Slack message draft is in the layer `surfaces/slack`.

## Open work

- No Portal page shows the email draft. The room, the routes and the agent tools exist.
  Recipients, a list of drafts, a schedule and a send are not built.
- The description review freezes in the page, not on the server. Of the two drafts,
  only the email draft has a server review snapshot.
- The description tools have no draft revision: the exact passage is the only check
  against a stale edit. Of the two drafts, only the email draft tools use
  `expectedRevision`.
- A browser store for unsent changes, a cached Portal and an offline start are not
  built. A reload loses each change that the server did not accept.
- The description draft and the email draft have no reset, archive or delete.
- A draft with another `schema_version` fails with `invalid_state`. No upgrade path for
  a stored draft exists.
- A Rust document core with Yrs is not built. The sources name it as a later option.

## Sources

- Plan 40, the product description
  draft. Its evidence in the archive:
  [the implementation record](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40-drafting-20260908.md).
- Plan 40C, the multiplayer module. Its
  evidence in the archive:
  [the agent cursor record](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/agent-cursor-completion/README.md),
  [the live acceptance record](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40C-live-acceptance-2026-10-01.md),
  [the end of menu schema v1](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-40C-menu-v1-retirement-2026-10-01.md),
  [the Slack draft record](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/agent-cursor-completion/production-slack-draft.json),
  [gate 1](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/agent-cursor-completion/production-gate-1.json),
  [gate 2](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/agent-cursor-completion/production-gate-2.json),
  [the propose permission journey](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/agent-cursor-completion/propose-permission-journey.json)
  and
  [the unbound channel journey](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/agent-cursor-completion/unbound-channel-journey.json).
  The hibernation decision is in
  [Plan 57](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/plan-57-live-delivery.md).
- Where a source differs from the code, this spec follows the code.
- E2E journeys in `workers/platform/tests/e2e/`: `product-description-draft.test.ts`,
  `product-description-draft-operation.test.ts`,
  `description-draft-reconnect.test.ts`, `collaboration-drafts.test.ts`,
  `books-room.test.ts`,
  `slack-draft-permission.test.ts`, `slack-email-draft-label.test.ts`,
  `pi-commerce-description.test.ts` and `commerce-propose-permission.test.ts`. In
  `collaboration-drafts.test.ts`, an agent's menu edit whose person loses the membership
  while it commits stays stored and returns `stored_access_ended`.
- Scripts: `scripts/plan40/` (a protocol peer, a browser fixture and a local Worker).
  The Plan 50 draft worker and its browser check were deleted with `scripts/plan-50/`
  on 2026-11-28;
  [the last tree](https://github.com/kiji-kinetics/pantry/tree/2ea6b4b3/scripts/plan-50)
  keeps them.
