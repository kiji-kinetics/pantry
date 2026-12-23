# FND-12 — Operations

An operation is one thing that a person or an agent can do or see in Pantry. Its area
defines it one time, and each caller gets it from that definition: the page through a
route, the agent through a tool. This spec holds the reads (level 0). Plan 200 holds the
levels of a change and the order of the work.

## What it does

### A read

- `defineRead` (`foundation/operations/read.ts`) takes the id (`order_times.read`), the
  title and the search words in English and Japanese, a description for the model, the
  lowest role, the readers of the content, the input, the subject, the view and `run`.
- **The role** is the role of the page that shows the content. The role of the person
  counts at each call, from the membership in D1.
- **The readers** state who may see the content (FND-07). `page_roles`: each member whose
  role opens the page. `asker`: only the person who asked, for a record about a customer
  or a record of that person.
- **The view** is a TypeBox schema: ids, states, numbers, times and marked texts. Each
  text states who wrote it (`writtenText`: `member`, `outside` or `pantry`) and has a
  limit. Each list has a limit and the field `more` (`boundedList`). A text or a list over
  its limit is cut, and `more` is then true. A definition with a bare text or an open list
  throws when its module loads.
- **The input** has no optional field, because a model provider refuses such a tool. A
  field that a caller can leave out is `orNull`.

### The gate

`runRead` does the same steps for each caller:

1. It checks the input. A wrong input answers `invalid` with the field.
2. It checks the role. A lower role gets `forbidden`.
3. For an agent, it asks if the content may enter the turn (`decideContextAdmission`).
4. It runs the read and cuts the answer to its limits.
5. For an agent, it records the observation before the model gets the answer. If the
   answer holds a text of a person outside the Organisation, the observation has the
   writer `outside`.

- A record that does not exist and a record that this person may not see have the same
  answer: `missing`.
- If the page also needs a permission that the person does not hold, the read answers
  `closed` with the name of the permission.
- If a store does not answer, the read answers `unavailable`. It never gives an empty list
  for a store that did not answer.
- A read changes nothing. An agent's read writes only its observation.
- A read never returns a secret. A sign-in code and a sign-in link are secrets.

### The callers

- **A page** calls `POST /v1/control/organisations/{org}/reads/{id}` with the input as the
  JSON body (`foundation/operations/read-page.ts`). An input can name a person, so it is
  not in the address. The answers are 200 with `view`, 422, 403, 404
  and 503. A page read has no flow, because only the person who signed in sees it.
- **An agent** has one tool for each read, with the id in tool form (`order_times_read`).
  `readTool` (`foundation/agent-tools/reads/reads.ts`) makes it from the definition. The
  tool acts for the person of the turn: the Portal person, or the Slack person whose
  account is a member.
- **The one capability** `portal.pages.read` opens the reads to the agents of an
  Organisation. It is on by default for each role, an administrator can switch it off, and
  an agent can ask for it. It replaces no role: the gate still checks the role of each read.
- A read is never in the first request of a turn. `tool_search` finds it by its name, its
  description and its words in both languages (FND-09).

### A read of several areas

`defineComposedRead` joins the parts of several areas. An area gives a `ReadPart`, and the
Worker lists the parts (`workers/platform/src/reads.ts`).

- The gate checks the role and the readers of each part. Nothing in the answer tells about
  a part that the role closes.
- Parts with the same readers are one source, so the turn records one observation for them.
- In a conversation with other readers, a part whose content they may not see stays out.
  The answer then says that some content is left out, with no count.
- The view can name a part that did not answer, as `notRead` does below.

### A page

`page_read` gives an agent what one page of the Portal shows. The person asks about the
page on the screen, or about another one, and no browser has to be open.

- **The place** is the page, the open record, the tab and the filter. It has ids and names,
  and no content. A chat message states the place of the person as this input (FND-09).
- `PAGE_CONTENTS` (`workers/platform/src/page-contents.ts`) states for each page the reads
  that show it, the tabs of each read, how the place fills their input, and the tools that
  read the rest. A page with no entry does not compile, and a read on a tab that the page
  does not have does not compile.
- With no tab, the place is the tab that opens first. The name of a page that moved, such
  as `tests`, reads its new page and tab. `page_read` refuses a tab that the page does not
  have, and it names the tabs.
- The server runs the reads of the place, each one through the gate, with the role of the
  person. The answer has the view of each read. A read that the person may not use says so
  in `notRead` with the reason, and the other reads still answer.
- `tools` lists what the agent calls itself: a read that needs an input that the place does
  not give, or a tool of an area with its permission. If the turn does not hold that
  permission, the agent asks for it (`request_permission`) or names it.
- `page_read` is in the first request of each turn that holds `portal.pages.read`, because a
  person asks about the screen from each page. One tool stands for all the pages.
- The prompt of a chat and the instructions of the agent hold the rule of a true "no": the
  agent reads the page and searches the reads before it says that something is not there.
  Then it says where it looked and which role may see it.

### What needs me

`needs_me.read` lists what waits for the person who reads, across the areas: decisions,
drafts, replies, orders to pack, failed payments, late shipments, bake proposals, low
stock, purchases to order, device faults and failed connections.

- The answer has one entry for each kind that has something: the page where the person
  acts, `youMayAct` for the role of the person, the count and at most 8 records. A record
  has an id, a few words, the time since it waits and the day when it is due.
- The order of the kinds is fixed (`NEEDS_ME_KINDS`): decisions first, then faults, orders,
  replies, stock and books.
- The decisions come from the same stores as `GET …/decisions` (FND-06).
- An area that is not set up has no entry. A kind whose store did not answer is in
  `notRead`, so the agent does not say that nothing waits there.

## Where it lives

| Work                  | File                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------- |
| The read and its gate | `foundation/operations/read.ts`, `read-registry.ts`, `read-window.ts`                    |
| The route of a page   | `foundation/operations/read-page.ts`                                                     |
| The tool of an agent  | `foundation/agent-tools/reads/reads.ts`, `foundation/tool-handlers/agent-tools/reads.ts` |
| What a page shows     | `foundation/operations/page-content.ts`, `workers/platform/src/page-contents.ts`         |
| What needs me         | `foundation/operations/needs-me.ts`, `needs-me-decisions.ts`                             |
| The reads of an area  | `areas/<area>/server/reads/`                                                             |
| Chats and projects    | `surfaces/portal/server/reads/`                                                          |
| The list              | `areas/<area>/server/reads/index.ts`, joined in `workers/platform/src/reads.ts`          |

## Add a read

1. Write the definition in `areas/<area>/server/reads/`. Use the function that the page
   uses. If that function writes, split the write from it first.
2. Add it at the end of the list of its area, `areas/<area>/server/reads/index.ts`.
   `workers/platform/src/reads.ts` joins the lists, and the tool follows from the list.
3. Write three plain questions in English and three in Japanese in
   `workers/platform/tests/e2e/read-questions/`. A read without them does not compile. The
   journey `reads-search` asks them all: the search must give the read in its 8 matches.
4. Ask for it in the journey of its area, in English and in Japanese.
5. Add it to the page that shows it, in `workers/platform/src/page-contents.ts`. The journey
   `page-read` reads each page.

## Open work

- Plan 200 holds the reads that do not exist yet and the changes.
- The Today page still reads the stores of its cards. It does not use `needs_me.read`.
