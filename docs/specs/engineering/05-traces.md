# ENG-05 — Traces

This spec describes how Kiji Pantry shows where the time of a request goes. A trace is
the list of the timed steps (spans) of one request, over each Worker, Durable Object,
database and container that takes part. The Workers runtime makes most spans itself.
Pantry adds the steps that the runtime cannot know, and a link for the two hops that the
runtime does not join. The traces are on in a traced local run. No production
configuration turns them on, and none sets the variable of the links.

## What it does

### The spans of the runtime

[Workers tracing](https://developers.cloudflare.com/workers/observability/traces/) needs
no SDK, so it adds nothing to the bundle and no CPU time for an exporter. When the traces
are on, the runtime makes a span for each call of D1, KV, R2, a queue, a Durable Object,
a service binding and `fetch`, and for each handler. A service binding and a Durable
Object call use the runtime's own context: one trace crosses them with no code of Pantry
and with no `traceparent`.

### The spans of Pantry

`withSpan` (`foundation/kernel/observability.ts`) runs one step in a span of
`tracing.enterSpan`. The names and the attribute keys are closed types.

| Span                           | Where                                | Attributes                       |
| ------------------------------ | ------------------------------------ | -------------------------------- |
| `gateway.request`              | The Worker entry                     | Kind of the route, status code   |
| `authorization`                | `authorizeOrganisationRequest`       | Role that the route asks, answer |
| `operation`, `read`            | The gate (FND-12)                    | Id of the definition, answer     |
| `agent.prepare`                | 5 of the 20 logged phases of a turn  | Phase                            |
| `agent.turn`                   | The harness of a turn                | —                                |
| `model.call`                   | One model request of the Pi turn     | Kind of the model route          |
| `tool.call`                    | One tool of the agent                | Name of the tool                 |
| `queue.publish`                | `sendTraced`                         | Type of the message, link        |
| `queue.consume`                | `consumeTraced`                      | Name of the queue, link          |
| `container.message_link_fetch` | The call of the link-fetch container | Status code, link                |
| `container.workspace_executor` | The call of the attachment container | Status code, link                |

`agent.prepare` covers the five phases that `measureSessionHarnessPreparation` runs:
`harness_input`, `harness_turn_authority`, `harness_model_route`, `harness_tool_host` and
`harness_history_restore`. The span opens before the work starts. The other 15 phases have
only a log line. `model.call` ends at the last token. A model request outside the Pi turn
(a policy check, a connection test, voice) has the `fetch` span of the runtime only.

### The two hops that the runtime does not join

`traceparent` crosses only a queue and the two containers below. The variable
`PANTRY_TRACE_LINKS` controls both. Only the value `on` turns the links on, and no
production configuration sets it.

- **A queue message.** A consumer starts a new trace. `sendTraced` puts a W3C
  `traceparent` into the body of the message. The attribute `pantry.link` has the same
  value on the `queue.publish` span and on the `queue.consume` span, so a person can find
  the second trace from the first. `consumeTraced` takes the key out before a parser sees
  the message, also when the variable is absent and also when the value is not valid.
- **A container.** The call sends the header `traceparent`. `message-link-fetch` and
  `workspace-executor` continue the trace (`crates/message-link-fetch/src/container_service.rs`,
  which `workspace-executor` includes with `#[path]`). Each request has one span, and one
  span for its main step. A container has no route to a collector, so it prints the spans
  as one line of OTLP/JSON into its log. The trace id finds the line. The spans are not in
  the picture of the trace.

When the variable is absent, a queue body has no added key, a container request has no added
header, and the container prints no line. `span.isTraced` does not decide this: Cloudflare
documents it as false only when observability is off, and observability is on in production
for the logs.

**The link and the sampling.** The ids come from `span.spanContext()`. When the runtime has
no such method, or the id is zero, there is no link. The flags are always `00`: Cloudflare
says that `traceFlags` and `isTraced` do not show the sampling decision, and that
`traceFlags` must not build a `traceparent`. So a link can name a trace that sampling
discarded. **Sampling does not limit the links or the container lines**: with the variable
on, each queue message gets the key and each container request prints a line.

### A traced local run

```bash
pnpm contracts:media
node scripts/traces/run-journeys.mjs --runs 3 reads-chat slack-actor-journey
node scripts/traces/report.mjs output/otel-bottlenecks
cargo build --release -p message-link-fetch -p workspace-executor
node scripts/traces/containers.mjs
node scripts/traces/links.mjs
```

- `run-journeys.mjs` starts an OTLP receiver on this machine (`receive.mjs`) and gives its
  address to the journey in `PANTRY_E2E_OTLP_ENDPOINT`. Each Worker of the E2E runtime then
  has a streaming tail Worker (`tail-worker.mjs`) that sends the spans there.
- `report.mjs` gives two tables for each journey: the time of each component, and the hops
  of each kind of request. The share of a component is the time when no deeper step worked.
- `containers.mjs` runs the two container services on this machine, because the E2E runtime
  starts no container. It fails when a service does not continue the trace of its caller, or
  prints a line for a request that has no `traceparent`.
- `links.mjs` runs the link code in the local Workers runtime with a real queue, in a traced
  invocation. It proves that the variable absent or `off` adds nothing, and that the parser
  of the queue accepts a message with a link. The local runtime has no `spanContext()`, so
  the script gives a fixed one. A journey therefore has no link.

**What a local number means.** The databases and the Durable Objects of a local run are on
the same machine, so a call takes 0 to 2 ms. In production each call crosses a network. The
time of a step is therefore not the time in production. The number of the calls, and the
number of the calls that wait for each other ("in sequence"), do hold in production,
because the code decides them.

## Contracts

- `withSpan`, `sendTraced`, `consumeTraced` and `containerHeaders` are the only way to a
  span. No other file imports `tracing`.
- A queue message can hold the key `traceparent`. Each consumer calls `consumeTraced`, so no
  parser sees the key. `parseContextProjectionCommand` refuses an unknown key; the other
  parsers of `pantry-events` and the parser of `pantry-cues` ignore one.

## Rules and limits

- **No content.** A span of Pantry holds names that the code gives, counts and states. It
  holds no text of a source, no id of a person, an Organisation or a record, no address and
  no error text (FND-07). A new attribute key needs the same check.
- **Bounds.** The runtime holds the spans of a Worker, so Pantry has no span buffer there. A
  container keeps at most `SPAN_BATCH_COUNT_MAX` (8) spans for one request. The local tail
  Worker keeps at most 200 closed and 2,000 open spans for one invocation. A full buffer
  drops the span. A container keeps at most `LOG_LINE_COUNT_MAX` (64) lines for its log. A
  separate thread writes them. When the log does not take them, a new line is dropped and the
  request does not wait.
- **Clock.** The Worker code reads no clock for a span. `RequestTrace` in the containers
  gets its clock as a parameter (`Clock`), so a simulation can fix the time.
- **No package.** The traces add no npm package and no crate.
- **No write.** A span causes no D1, KV, R2 or queue write, and no alarm.
- **The runtime's own spans do hold more**: the full address of an incoming and an outgoing
  request, the text of an SQL statement, the keys and the value metadata of KV, and the keys
  and the custom metadata of R2 objects. See "Turn the traces on in production".
- The clock of a Worker moves only at an I/O call, so a step that only calculates can show
  0 ms.
- No span of Pantry covers the shop gateway in the shop, the browser of the person, the
  physics of `BakerySimulationContainer` (`areas/kitchen/server/simulation/container.ts`) or
  the Rust code of the ChatGPT exit. A call of the simulation container has the runtime's own
  span only.
- The Workers of the exits (`MODEL_EXIT`, `CHATGPT_EXIT`, `VAULT_ONEPASSWORD`) write no
  request log on purpose. Leave their traces off.

## Turn the traces on in production

This is a release and a decision of the owner.

### What the runtime's own spans can show

| Data                                                                                 | Where it is           | Removed by `redact_query_string`     |
| ------------------------------------------------------------------------------------ | --------------------- | ------------------------------------ |
| Slack `response_url` (`surfaces/slack/server/interaction-reply.ts`), a secret        | Path, outgoing        | **No**                               |
| The host of a link that a customer wrote (the DNS question names it)                 | Query, outgoing       | Yes, if the key covers outgoing ones |
| The id of a Gmail message or a Drive file                                            | Path, outgoing        | No                                   |
| The search text of the Inbox (Gmail `q`)                                             | Query, outgoing       | Yes, if the key covers outgoing ones |
| The signed address of a file                                                         | Query, outgoing       | Yes, if the key covers outgoing ones |
| OAuth `code` and `state`, the token of an identity link                              | Query, incoming       | Yes                                  |
| The keys and the value metadata of KV; the keys of the outside apps hold a person id | Attributes of KV      | No                                   |
| The key and the custom metadata of an R2 object (who saved it, its hash)             | Attributes of R2      | No                                   |
| The text of an SQL statement                                                         | `db.query.text` of D1 | No                                   |

- **`pantry` cannot have traces on until the path secret is handled.** It answers a Slack
  click at the `response_url`. For 30 minutes, a person who reads the address can write in
  that Slack channel as Sous Chef. Two changes handle it. The first is an answer with the bot
  token, which is in a header (`chat.postEphemeral`, `chat.update`). The second is a small
  Worker with its traces off, which gets the address in the request body and makes the call.
  The first needs no new Worker.
- `pantry-slack-ingress` serves only the two Slack addresses and calls no `response_url`: it
  passes a click to `pantry`. Its addresses hold no secret.
- `pantry-code-sandbox` holds no credential, no database and no storage, and makes only RPC
  calls. Its spans name the methods.
- Pantry's own code writes no KV value metadata. The OAuth library of the outside apps does:
  the id of the app and the resource of each grant.
- The buyer tokens of the shop are in headers. Nobody checked each provider address of
  `pantry-commerce` and `pantry-ledger` for a secret in the path. Check them before step 4.
- **Not confirmed:** the Cloudflare page lists `db.query.text` and does not say if it holds
  the bound values. The local spans hold the statement with `?` and no value.
- **Not confirmed:** Cloudflare says that `redact_query_string` "removes query strings from
  request URLs in both logs and traces". It does not name outgoing requests. The installed
  Wrangler (4.107) does not know the key.
- Without a Customer Metadata Boundary, Cloudflare can store the traces outside Japan.

### Cost

Cloudflare includes 50 GB of ingestion and 10 GB-months of storage in a month (from 1
December 2026). Then one GB of ingestion costs USD 0.25 and one GB-month of storage costs
USD 0.10. The retention is 7 days, so one GB is 7/30 of a GB-month. The prices below are list
prices before the included amounts.

| Load                                       | Spans       | GB  | All traced | 5% traced |
| ------------------------------------------ | ----------- | --- | ---------- | --------- |
| One deployment with one idle shop, 30 days | 1.3 million | 1.3 | USD 0.36   | USD 0.02  |
| One million page reads                     | 24 million  | 24  | USD 6.56   | USD 0.33  |
| One million chat answers                   | 380 million | 380 | USD 103.87 | USD 5.19  |

**These are estimates, not limits.** They use 1 KB for one span, and that is an assumption. A
local span is 0.5 to 0.8 KB after the tail Worker dropped most attributes of the runtime. A
production span keeps them, so it can be larger. Measure the size in the first traced week.

The measured counts, from local journeys on 30 December 2026 (spans of SQLite statements in a
Durable Object left out, because production makes none):

| Count | What it is                                             | Source                       |
| ----- | ------------------------------------------------------ | ---------------------------- |
| 1,843 | The second hour of `idle-tenant-cost`, with all crons. | 720 hours: 1.3 million spans |
| 24    | `GET …/decisions` in `shop-discounts`. Other page      | Median of 18 requests        |
|       | reads had 10 to 32.                                    |                              |
| 380   | A chat answer that calls `projects.read` in            | Median of 6 requests         |
|       | `reads-chat`. Other answers had 287 to 700.            |                              |

The links add to this when `PANTRY_TRACE_LINKS` is on, and sampling does not lower them. A
container line is at most 0.74 KB, so one million container requests add 0.74 GB: USD 0.20,
if Cloudflare bills them as logs. The key adds 70 bytes to a queue message, and a message is
billed for each 64 KB. A span writes no row, no KV key, no R2 object and no queue message.

### The steps

1. Handle the path secret of the Slack `response_url`. Before this, turn on no traces for
   `pantry`.
2. Upgrade Wrangler to a version whose schema knows `redact_query_string`.
3. Release the code with the traces off and the variable absent. From this release on, each
   consumer accepts a linked message. The release before it does not: its parser refuses a
   `context.projection.v1` message with the key, five times, and then the message goes to
   `pantry-event-dlq`.
4. In a second release, write this for `pantry` (`workers/platform/wrangler.jsonc`),
   `pantry-slack-ingress` (`wrangler.slack-ingress.jsonc`), `pantry-code-sandbox`
   (`wrangler.code-mode-sandbox.jsonc`), `pantry-commerce`, `pantry-ledger` and `kiji-shop`
   (`apps/storefront`):

   ```jsonc
   "observability": {
     "enabled": true,
     "redact_query_string": true,
     "traces": { "enabled": true, "head_sampling_rate": 0.05 },
   },
   ```

5. Prove on test requests that an outgoing address has no query and that `db.query.text` has
   no value.
6. Set `PANTRY_TRACE_LINKS` to `on` for `pantry`. The two containers need the new image. The
   release follows [the deploy runbook](../../runbooks/platform-production-deploy.md).
7. Read the traces in the Cloudflare dashboard: Workers & Pages, Observability, Traces.

**Before a rollback past the release of step 3**, take `PANTRY_TRACE_LINKS` away and wait until
`pantry-events` and `pantry-cues` are empty. A linked message that waits in a queue reaches the
old parser otherwise.

A later compatibility date can turn the traces on together with `observability.enabled`. Read
the change notes before you move the date.

## Open work

- The traces are off in production, so no production time of a D1 call or an Actor call is
  known.
- The span line of a container is in its log only.

## Sources

- Cloudflare documentation, read on 30 and 31 December 2026: Workers traces, custom spans, spans
  and attributes, known limitations, Workers Logs, Observability pricing.
- Journeys of this subsystem: each file of `workers/platform/tests/e2e`, with
  `scripts/traces/run-journeys.mjs`.
