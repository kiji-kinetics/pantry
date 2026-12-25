# MCP-01 — Outside apps

A person can read the records of a shop from an AI app outside Kiji Pantry: Claude,
ChatGPT, Codex or Antigravity. Pantry is a server of the Model Context Protocol (MCP), the
standard that these apps use for tools. An owner or admin allows outside apps for the shop.
Then each member connects an app with the Pantry sign-in, and the app asks with the role of
that member. The tools of an app are the reads of FND-12, which the pages and Sous Chef use
too. An app reads shop records only, and it changes nothing.

## What it does

An **outside app** is an AI app that is not a part of Pantry. A **connection** joins one
member, one Organisation and one outside app. The **permission** is the choice of an owner or
admin that outside apps may read the shop.

### Allow outside apps

- The section **Connected apps** is on the page Settings. A switch allows outside apps. It
  is off until an owner or admin turns it on.
- The section shows the address of the shop, `<public origin>/mcp/<organisation>`. A person
  adds this address to an app, as a connector or as an MCP server.
- The list has each connection with its app, its member, the day when it started, its last
  use and the names of what it read. An owner or admin sees each connection. Another member
  sees their own.
- **Disconnect** asks one question in its row and then ends the connection. A member ends
  their own connection, and an owner or admin ends each one.
- If the switch is off, each connection has ended. A later switch-on starts with none.

### Connect an app

1. The person adds the address in the app. The app gets 401 with the address of the
   metadata, and reads there where the sign-in is.
2. The app opens the consent page of Pantry in a browser. If the person has no Portal
   session, Google signs them in and they come back to the page (FND-06).
3. The page checks the membership, the permission of the shop and the app, in this order. A
   check that fails gives a page with the reason and with what to do next.
4. The page names the app, the shop, the role of the person, what the app can read with this
   role, what it never gets, and where the browser goes next. The names of the reads come
   from the tools of the role. The person presses **Connect** or **Don't connect**.
5. Pantry opens the connection, writes the activity line `outside_app.connect` and sends the
   browser back to the app. The app gets its tokens and asks with them.

The consent page has the language of the person, English or Japanese. A page for somebody
who is not a member is in English. Only the person whom the page asked can answer it. If
another person signed in to Pantry meanwhile, the answer connects nothing.

### The apps that Pantry knows

`apps.ts` lists the apps. An app names itself with the address of its public client document
(a Client ID Metadata Document). `apps.ts` has the exact address of each document, so the
address says which app it is. ChatGPT can also have one document for each connector. Pantry
shows its own name for the app, not the name in the document. It connects no other app, and
it has no registration of new clients.

`chatgpt.com` refuses a request with the header `CF-Worker` that does not come from
Cloudflare. A Worker on the computer of a developer sends this header, so ChatGPT and Codex
cannot connect to a local shop. In production the Worker reads the documents of the five
apps (tested on 25 December 2026). A sign-in that fails writes the log line
`outside_apps.sign_in_refused` with its `reason`.

### What a connection reads

- `tools/list` gives the tools that the role of the member reaches. `tools/call` runs one.
  Pantry offers no resource, no prompt and no subscription.
- Each tool is a read of FND-12 with `outsideApps: "may_read"` in its definition. The gate
  of the read checks the mark, the input and the role again at each call. The input and the
  view are the same as for Sous Chef.
- A read with no mark does not leave Pantry. A definition whose content is for one person
  alone (`asker`), or that holds a text of a person outside the Organisation, throws at the
  start of the Worker when it has the mark.
- `page_read` gives what one page shows. A read of the page that may not leave stays out, and
  `leftOut` then says that the page shows more in Pantry. A page with no read that may leave
  is not in the input of the tool.
- `needs_me_read` gives the kinds whose part has the mark: the bake proposals, the low stock
  and the purchases to order. `notShownHere` says that other kinds are not in the list.

| Tool                                                                                | Lowest role |
| ----------------------------------------------------------------------------------- | ----------- |
| `page_read`, `needs_me_read`                                                        | Viewer      |
| `bake_plan_read`, `costs_read`, `inventory_read`, `recipe_read`, `shop_hours_read`  | Viewer      |
| `bank_payouts_read`, `discounts_read`, `roster_read`, `sales_read`, `shop_day_read` | Operator    |

An app never gets customer data, orders with a name, mail, chats, payroll, the books or the
Vault. A read never returns a secret (FND-12).

### Each call

One statement on the regional D1 checks a call. It reads the connection, the permission, the
state of the Organisation and the membership as they are now, with the placement. So a change
of a role counts at the next call. If the connection, the permission or the membership ended,
the app gets 401 and must connect again. If D1 does not answer, or the Organisation moves to
another cell, the call fails and the connection stays.

A request holds one message. A list of messages gets 400.

### The ends of a connection

| End                                       | What happens                                                          |
| ----------------------------------------- | --------------------------------------------------------------------- |
| A member or an admin disconnects the app  | The row is deleted                                                    |
| An owner or admin turns the switch off    | The permission and the rows of the shop are deleted                   |
| A member is removed from the Organisation | The rows of the member are deleted in the same batch                  |
| The Organisation is archived              | The permission and the rows of the shop are deleted in the same batch |
| 30 days with no read and no sign-in       | A call is refused, and the daily pass deletes the row                 |

- The connection lives while its row exists. An end counts from the next call, also for a
  token that is not old.
- An Organisation that is restored starts with the switch off.
- An app can revoke its own tokens. The row then stays in the list until a person disconnects
  the app or 30 days pass.
- A new sign-in of the same app and member keeps the row. A sign-in after an end makes a
  new connection with a new id, so an old token never works again.

## Contracts

### The addresses

Each Organisation is its own sign-in server and its own resource, with the one address
`/mcp/<organisation>`. So a token of one shop is no token of another shop.

| Address                                                      | Purpose                                                        |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| `/mcp/<organisation>`                                        | The MCP server, Streamable HTTP with no session                |
| `/mcp/<organisation>/authorize`                              | The consent page (`GET`) and the answer of the person (`POST`) |
| `/mcp/<organisation>/oauth/token`                            | The tokens: a code with PKCE `S256`, or a refresh token        |
| `/.well-known/oauth-protected-resource/mcp/<organisation>`   | The metadata of the resource                                   |
| `/.well-known/oauth-authorization-server/mcp/<organisation>` | The metadata of the sign-in server                             |

- The metadata reads no record, and it is the same for each well-formed id. So it does not
  say if an Organisation exists.
- There is one scope, `shop:read`. The library `@cloudflare/workers-oauth-provider` keeps the
  grants and the hashes of the tokens in `POLICY_KV`. The `userId` of a grant is the id of
  the connection.
- A request to the MCP server with the `Origin` of another site gets 403. The answer of the
  consent page must have the `Origin` of Pantry.

### Data

- **Regional D1**: `outside_app_permission` (a row is the permission) and
  `outside_app_connection` (one row for each member and app). A row holds no token, no text
  of a person and no text of a record. `reads_used` has the last time of each tool.
- **The patch** `outside-apps-regional-d1-patch.sql` of `workers/platform/scripts/` makes both
  tables. Apply it to each regional database before the upload of the Worker. It is safe to
  run two times.
- **Bindings**: `OUTSIDE_APP_CALLS` (a rate limit) and `POLICY_KV`. The compatibility flag
  `global_fetch_strictly_public` is on, because the Worker reads the client document of an app.
- **The page** calls the read `outside_apps.read` and the operations `outside_apps.allow`
  (admin, level 3) and `outside_app.disconnect` (viewer, level 2). Both operations are
  `humanOnly`, so no agent asks for them (FND-12). Sous Chef can read `outside_apps.read` and
  tell a person how to connect an app.
- **The view**: `OutsideAppsView` in `packages/control-api/src/portal/outside-apps.ts`.

### Code

| Work                         | File in `surfaces/outside-apps/`                                    |
| ---------------------------- | ------------------------------------------------------------------- |
| The addresses                | `server/route.ts`                                                   |
| The limit of the requests    | `server/call-limit.ts`                                              |
| The apps that Pantry knows   | `server/apps.ts`                                                    |
| The sign-in                  | `server/oauth/shop-server.ts`, `token-client.ts`                    |
| The consent page             | `server/oauth/authorize.ts`, `consent-page.ts`                      |
| The check of a call          | `server/mcp/call.ts`                                                |
| The tools and the MCP server | `server/mcp/tools.ts`, `server.ts`                                  |
| The rows                     | `server/store.ts`                                                   |
| The operations and the read  | `server/operations/outside-apps.ts`, `server/reads/outside-apps.ts` |
| The section of Settings      | `ui/features/connected-apps/`                                       |

The Worker gives the surface its list of tools (`workers/platform/src/outside-app-tools.ts`),
from the registry of the reads and from `PAGE_CONTENTS`.

## Rules and limits

| Limit                                 | Value            | Constant                |
| ------------------------------------- | ---------------- | ----------------------- |
| Requests of one connection            | 60 in 60 seconds | `OUTSIDE_APP_CALLS`     |
| Token requests of one network address | 60 in 60 seconds | `OUTSIDE_APP_CALLS`     |
| Characters of one answer              | 140,000          | `MAX_ANSWER_CHARACTERS` |
| Bytes of one request                  | 64 KiB           | `MAX_REQUEST_BYTES`     |
| A connection with no use              | 30 days          | `IDLE_CONNECTION_DAYS`  |
| A new record of the use of one read   | After 60 seconds | `USE_RECORD_MS`         |

- A request above the limit gets 429 with `Retry-After: 60`. The connection stays.
- An answer above the limit is refused with words that tell the app to ask for less.
- **How a read may leave.** A read of shop records adds `outsideApps: "may_read"` to its
  definition, and an input to the list of step 5 of the journey. The tool, the entry in the
  tool list and its place in `page_read` follow. A read about a customer, a message, a
  payroll or one person alone gets no mark.
- **What a person agrees to.** What an app reads goes to the account of the person at the
  maker of the app, under the terms of that account. The switch and the consent page say it.
- **Idle cost.** No cron trigger, alarm, poll or queue message belongs to outside apps. The
  daily pass has one more delete, which writes no row when no connection ended. So an
  Organisation with a connection that nobody uses writes nothing.
- **The cost of a use.** A call reads D1 and KV, and it writes about one row for each tool in
  a minute. A new access token each hour writes two values in KV. A connection that a
  person uses for 8 hours on each day of a month writes about 500 values in KV, which cost
  about $0.003.

### Boundaries

- **FND-12** owns the reads, the gate and the mark `outsideApps`.
- **FND-06** owns the members, the roles and the Portal sign-in.
- **FND-07** owns the information flow inside Pantry. A call of an outside app is no turn, so
  it has no label. The mark of the read decides.
- **INT-01** owns the other direction: a provider or an MCP server that a shop connects to
  Pantry, so that Sous Chef reads there.

## Open work

- **Changes.** An outside app reads only. A change from an outside app needs a decision in
  Pantry.
- **The other reads.** Each read of an area that becomes a `defineRead` can get the mark.
- **Not proven:** a connection from each of the real apps to a deployment. The journey uses
  the MCP client library that the makers of such apps can use, and the client documents with
  the addresses of the makers.

## Sources

- The E2E journey `workers/platform/tests/e2e/outside-apps.test.ts`: a client of the official
  library signs in, reads, and loses its connection in each way of the table above. Its
  artifact is `output/outside-apps/connected-shop.json`. `idle-tenant-cost.test.ts` has a
  shop with a connected app.
