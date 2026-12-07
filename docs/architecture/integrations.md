# Integration architecture

This document describes how provider traffic enters Pantry, how agents reach
providers through typed capabilities, and how an Organisation connects a
built-in provider. It describes the code as built. Commerce behavior belongs to
Commerce; see [the Commerce spec](../../services/commerce/docs/spec.md).

| Replaces                                                   | Section                                           |
| ---------------------------------------------------------- | ------------------------------------------------- |
| Spec 5 — Integration Gateway and Connector Ingress         | [Ingress gateway](#ingress-gateway)               |
| Spec 10 — Capabilities, Provider Actions, and Tool Gateway | [Capabilities and tools](#capabilities-and-tools) |
| Spec 12 — Provider Connection and Provisioning             | [Provider connections](#provider-connections)     |

Related: [Security architecture](./security.md) (egress, Vault, action
ledger, approval), [Onboarding architecture](./onboarding.md), the
[IFC integration guide](../../foundation/authority/policy/information-flow/README.md),
and provider setup for [Google OAuth](../integrations/google-oauth.md),
[OAuth configuration](../deployment/organisation-integration-oauth-configuration.md),
[Google Drive](../deployment/google-drive-credentials.md) and
[Slack distribution](../deployment/slack-public-distribution.md).

This document uses the Actor names of `AGENTS.md`. The Durable Object classes
are `ConnectorDO`, `CaseDO`, `SessionDO` (`AgentSessionActor`) and
`OrganisationDO` in [`actors/`](../../workers/platform/src/actors/).

## Ingress gateway

The Integration Gateway is the public provider boundary of the Platform Worker
([`integration-gateway.ts`](../../workers/platform/src/integration-gateway.ts),
[`gateway-routing/`](../../surfaces/webhooks/server/gateway-routing/)). It
verifies a provider request, parses it once into a typed record, resolves the
Organisation and the integration account, and hands durable work to an Actor
or a Queue. Raw bodies and provider SDK objects stop at that parser.

The gateway owns no conversation, Case history, agent session, provider cursor
or delivery retry state. `ConnectorActor` owns ingress deduplication, Case
routing and addressed delivery. `CaseActor` owns Case context, assignments,
accepted proposals and the output outbox. Direct authenticated APIs, such as
Portal chat, address `CaseActor` without a Connector.

| Path                                     | Source                             | Handling                                      |
| ---------------------------------------- | ---------------------------------- | --------------------------------------------- |
| `/slack/events`                          | Slack Events API                   | Connector admission before acknowledgement    |
| `/slack/interactions`                    | Slack button clicks                | Platform Worker verifies and answers          |
| `/slack/install`, `/slack/install/start` | Slack OAuth install                | Slack installation flow                       |
| `/hook/square/:org`                      | Square Terminal webhook            | signature, then terminal state                |
| `/hook/commerce/:org`                  | Commerce merchant webhook        | signature, then a queued feed read            |
| `/hook/email/google`                     | Gmail watch through Google Pub/Sub | `email.change.v1` on the event Queue          |
| `/hook/whatsapp`                         | WhatsApp Cloud API                 | WhatsApp Case ingress                         |
| `/v1/control/providers/...`              | provider OAuth callback            | [Provider connections](#provider-connections) |

### Slack ingress

```text
Slack request to /slack/events
  -> Slack ingress Worker: verify with its copy of the signing secret,
     resolve the thread route, ConnectorActor accepts -> acknowledge
  -> otherwise the Platform Worker: verify with the authoritative secret,
     resolve Organisation, account and person, admit the message,
     ConnectorActor.acceptCaseWork -> acknowledge, or 503
  -> ConnectorActor starts the work -> CaseActor.acceptTrigger
```

The Slack ingress Worker
([`slack-ingress/handler.ts`](../../surfaces/slack/server/slack-ingress/handler.ts))
loads only this path, so a message reaches its Connector sooner. It refuses
nothing; the Platform Worker decides every request that it does not complete.
Both call `decideSlackCaseAtConnector`
([`slack/connector-ingress.ts`](../../surfaces/slack/server/connector-ingress.ts)).
A timestamp more than 300 seconds old is rejected. The Worker acknowledges
only after `ConnectorActor` stores the work; otherwise it answers
`503 slack_event_not_durable` and Slack retries. The Connector alarm recovers
expired leases and scheduled retries. A fresh mention root creates a
deterministic Case; a thread follow-up resolves the same Case. Forward Events
API delivery is the context source, not an implicit history backfill.

### Queued ingress and commerce webhooks

Work that needs no answer in the request goes to `EVENT_Q` (`pantry-events`) or
`CUE_Q` (`pantry-cues`). Each module owns its message types (`queue-messages.ts`
in `commerce/`, `schedules/` and `mail/`, and
`slack/case-command-message.ts`).
[`ingress-queue.ts`](../../surfaces/webhooks/server/ingress-queue.ts) holds the
union of the `EVENT_Q` messages and picks the parser. The types are
`slack.case_command.v1`, `commerce.delivery.v1`,
`commerce.outbox_reconcile.v1`,
`email.change.v1` and `agent_schedule.dispatch.v1`. Consumers parse each body
again. Retries reuse deterministic delivery and observation identities, so
at-least-once delivery has one effect.

A commerce webhook binds the event to one active merchant binding before it
parses the body. A Commerce merchant posts every event to
`/hook/commerce/:org`
([`commerce-webhooks.ts`](../../workers/platform/src/commerce-webhooks.ts)).
The post carries no change: a valid signature, less than five minutes old,
queues a feed read. The feed stays the truth, and a one-minute reconcile covers
a lost post. Accepted events update rebuildable Platform projections and may
create Cue matches. The provider or Commerce stays authoritative.

### Addressing, idempotency and attachments

A Connector ingress record carries the Organisation, Connector, integration
account, provider, environment, native event identity, typed payload, times,
verified principal, correlation identity and attachment references.

A `ConnectorAddress`
([`types/ConnectorAddress.ts`](../../packages/contracts/src/types/ConnectorAddress.ts))
is an immutable destination: `slack` (thread reply with `threadTs`),
`slack_channel`, `email_thread` or `whatsapp_conversation`. `CaseActor`
copies it into each outbox entry. `ConnectorActor` delivers from that copy and
reads no mutable Case state during the effect. A Slack answer streams with
`chat.startStream`, `chat.appendStream` and `chat.stopStream`
([`slack-stream.ts`](../../workers/platform/src/slack-stream.ts)). Each part
waits for the information-flow check of its destination. The provider receipt
settles the exact outbox entry.

- `connector_ingress` in `ConnectorActor` SQLite has a unique
  `native_event_id`. A repeat returns the accepted Case as `duplicate`. The
  same identity with other content fails with `connector_ingress_conflict`.
- `connector_delivery` has a unique `idempotency_key`. A retry keeps one
  provider idempotency identity.
- A repeated provider callback returns its existing attempt or receipt.
- Attachments are checked for metadata and size, then stored as
  Organisation-scoped, content-addressed R2 objects under
  `attachments/<organisation>/`. Records carry references, not bytes
  ([`stored-attachment.ts`](../../workers/platform/src/stored-attachment.ts)).
  The harness gets an attachment only after Case and session authorization.

An invalid signature or OAuth state is rejected before any side effect. An
unknown or inactive account creates no Case. A malformed or oversized payload
gets a bounded typed rejection. A Case admission failure records the Connector
outcome and creates no session.

A new provider adds a boundary parser, a workflow in the
[compiled provider catalogue](#compiled-provider-catalogue), discovery, the
canonical ingress mapping and, if it delivers output, a `ConnectorAddress`
branch with receipts. The gateway loads no provider code at run time.

## Capabilities and tools

Agents and generated code reach providers only through typed capabilities.
`AgentSessionActor` owns the accepted tool catalog, the tool-call budget,
private history and the turn. The Harness Tool Host
([`embedded-harness-tool-host.ts`](../../foundation/agent/actors/embedded-harness-tool-host.ts),
[`agent-tools/`](../../workers/platform/src/agent-tools/registry.ts))
parses arguments and runs the trusted handlers. `OrganisationActor` owns the
action ledger. A Connector delivers. It is not a tool executor and not a
commerce source of truth.

| Class                    | Examples                                   | Execution                        |
| ------------------------ | ------------------------------------------ | -------------------------------- |
| Commerce read            | products, inventory, orders, fulfillment   | trusted handler over projections |
| Workspace read or change | query, product folder update               | trusted workspace boundary       |
| Case operation           | proposal, follow-up, side Case, permission | typed Actor RPC                  |
| Message read             | current attachment, authored link          | message tools                    |
| Governed provider effect | cancel, publish, price, payout             | action ledger and approval       |
| Connector delivery       | Slack, email or WhatsApp output            | `ConnectorActor`                 |
| Bounded composition      | filter, join, aggregate, branch            | Code Mode                        |
| Heavy execution          | Linux filesystem work                      | `WorkspaceExecutorContainer`     |

### Catalog and admission

`CAPABILITY_KEYS` in
[`capability-catalogue.ts`](../../foundation/authority/authorization/capability-catalogue.ts)
is the closed list of capability identities, such as `message.link.read`,
`integration.discovery.read`, `commerce.order.cancel` and `file.read`. Each
built-in provider declares the capability IDs that its connection supplies.
Grants target a capability and a resource
(`AccessGrantTarget`, a TypeBox schema in
[`access-control.ts`](../../packages/contracts/src/access-control.ts)).

The session tool catalog is an immutable set of model-visible definitions and
trusted handlers. Its `toolCatalogDigest` is bound to the session checkpoint.
The catalog is the intersection of the agent's
requirements, the subject's grants, the Organisation policy, the assignment
scope and the healthy integration capabilities. A tool name, argument,
instruction or playbook cannot widen it.

Before a handler runs, trusted code checks the session, lease, catalog,
budget, resource scope, policy, grant, approval and credential generation.
Then the session commits one capability claim. A direct call and each nested
Code Mode call use the same claim.

### Message tools

`inspect_message_attachment` (`message.attachment.inspect`) reads bounded text
or metadata from one attachment of the current turn. `read_message_link`
(`message.link.read`) fetches one public HTTP(S) link that the author wrote
([`message-tools.ts`](../../foundation/agent/actors/message-tools.ts)).
An attachment from another message, or a URL that the model composed, is
refused before any read.

The link reader
([`message-link-reader.ts`](../../workers/platform/src/message-link-reader.ts))
sends no credential or cookie. It resolves the host over DoH, refuses
non-public addresses, revalidates each redirect and bounds the body.
`MessageLinkFetchContainer` pins the request to the validated address. The
receipt records the origin and a path digest, never the query or fragment.

### Commerce reads and governed actions

Commerce reads use Platform's commerce projections (the Commerce Read Layer),
which Commerce feeds. Results are bounded and
sensitivity-classified. Raw payloads, SDK clients, SQL and credentials are not
available to the harness. Commerce tools resolve the selected `CommerceSystem`
([`organisation-commerce-system.ts`](../../foundation/connections/data/organisation-commerce-system.ts)):
`builtin_commerce` (a Commerce merchant binding), the only kind. Each read
and action binds that system and its revision.

A provider mutation starts as a typed proposal, such as
`commerce_propose_action`. `OrganisationActor` records the normalized
parameters in the ledger
([`action-ledger.ts`](../../foundation/authority/actors/action-ledger.ts));
see [Action ledger](./security.md#action-ledger) and
[Approval](./security.md#approval). `ActionAuthority` is `commerce_system` or
`integration_account`.

`CommerceActionRequest`
([`commerce-actions.ts`](../../workers/platform/src/commerce-actions.ts))
lists the commerce actions, and each source supports a subset
([`harness-commerce-proposal.ts`](../../areas/commerce/server/actors/harness-commerce-proposal.ts)):
`commerce` supports `publish_catalog_listing`, `cancel_order`,
`attach_tracking` and `adjust_offer_price`.
[`commerce-provider-execution.ts`](../../workers/platform/src/commerce-provider-execution.ts)
runs an approved action through `@commerce/client`. The handler gets the canonical connection authority,
the normalized parameters and the stable effect identity. Browser and model
input cannot supply a host, credential, account or environment.

A rejected proposal is terminal and gets no effect identity. Settlement
stores the receipt and refreshes the projection, which is the visible result.
A Case summary after an action is a delivery receipt only.

### Code Mode

Code Mode composes capability calls within one assignment. Pi is the only
harness. A Pi script runs in the QuickJS VM of the `CodeModeSandbox` Worker
([`code-mode-sandbox/worker.ts`](../../workers/platform/src/code-mode-sandbox/worker.ts),
[`wrangler.code-mode-sandbox.jsonc`](../../workers/platform/wrangler.code-mode-sandbox.jsonc)),
and the reservation records the placement `cloudflare_sandbox_worker`. The
sandbox has no credential, database, storage, route or outbound binding. A
script reaches a capability only through the exchange that the Session Actor
passes in. Without the `CODE_MODE_SANDBOX` binding, a script is refused before
admission.

Generated code cannot allocate an executor, call itself, create a child
session, get credentials or Actor bindings, use the network, install packages,
query D1, or approve or settle its own effects. Pi owns the replay of a script
and the order of its calls. Pantry owns admission, the lease, the deadline,
capability claims, the source check of each result, receipts, settlement and
delivery
([`code-mode-admission.ts`](../../foundation/agent/actors/code-mode-admission.ts)).
One script runs in an accepted turn.

After a process loss, the next runtime generation binds the reservation to its
new lease at `CodeModePlatformGovernorActor` and at the Organisation. The
script resumes only after both confirm. Pi gives each recorded result to the
script again, and `authorizeSources` checks its sources first. The deadline,
admission digest and counted calls do not change. An in-flight call runs again
only when a repeat is safe
([`pi-tool-replay.ts`](../../foundation/agent/actors/pi-tool-replay.ts)).
Reads, Kitchen surface commands, `codemode`, `tool_search` and named
proposals run again from any caller. `commerce_propose_action` runs again
only from a script, and the owner returns the first proposal. Every other call waits for an operator.

If the sandbox fails or changed, or another catalog or policy admitted the
execution, the script settles as failed and the turn continues. If the
reservation expired or an owner refuses the new lease, the turn ends and both
owners release the reservation.

### Heavy execution and tool errors

`WorkspaceExecutorContainer`
([`workspace-executor-container.ts`](../../foundation/agent/workspace-executor-container.ts))
materializes an immutable workspace revision and runs the accepted task with
`enableInternet = false`. It returns content-addressed artifacts, measured
usage and a `ValidatedProductFolderChangesetV1`.
[`workspace-execution-coordinator.ts`](../../workers/platform/src/actors/workspace-execution-coordinator.ts)
checks that the changeset names the same Organisation, workspace and base
revision before
[`workspace-revision-store.ts`](../../foundation/agent/workspace-revision-store.ts)
accepts a new revision. The released executor keeps no session, Case,
credential or provider authority.

Tool results carry typed, bounded errors. Provider bodies never become error
text, and audit records hold no credentials.

## Provider connections

This section covers the built-in providers. Model route sign-ins and the
Commerce merchant binding have their own flows.
[`provider-lifecycle/`](../../areas/integrations/server/provider-lifecycle/)
owns attempts, provisioning and observation.
[`data/integration-account.ts`](../../foundation/connections/data/integration-account.ts)
owns the connected identity. The Vault owns credential values.
[`provider-workflows/`](../../areas/integrations/server/provider-workflows/) own
provider sequencing, and
[`provider-adapters/`](../../areas/integrations/server/provider-adapters/) own
URLs, requests and parsers. Shared code accepts only provider-neutral results.

### Compiled provider catalogue

`PROVIDER_ADAPTERS` in
[`provider-adapters/catalogue.ts`](../../areas/integrations/server/provider-adapters/catalogue.ts)
is the only behavioral registry. Each entry declares its data classes,
capability IDs, connection family, onboarding adapter, `completeConnection`,
`observe`, `remove` and `manualActionInstruction`. Shared code has no
provider-name dispatch. `ActiveIntegrationProvider` is the union of six
providers:

| Provider       | Family          | Removal; manual instruction if it fails                             |
| -------------- | --------------- | ------------------------------------------------------------------- |
| `gmail`        | OAuth, PKCE     | Google grant revoke; `revoke_gmail_access_in_google`                |
| `google_drive` | OAuth, PKCE     | Google token revoke                                                 |
| `slack`        | OAuth           | `apps.uninstall`; `remove_slack_app_in_slack`                       |
| `square`       | OAuth           | provider cleanup; `revoke_square_access_in_square`                  |
| `whatsapp`     | Embedded Signup | unsubscribe the app from the WABA; `remove_whatsapp_access_in_meta` |

Deployment configuration and account state still decide if a provider is
usable; `configurationIsValid` checks the application configuration before a
start. Observation returns current evidence or `observation_unsupported`. It
cannot report a connection healthy from stored configuration alone.

### Connection routes

Routes are in
[`control/routes/integrations.ts`](../../areas/integrations/server/control/routes/integrations.ts),
under `/v1/control/organisations/:organisationId` unless shown. The patterns
accept only the six providers.

| Method   | Path                                                       | Purpose                                         |
| -------- | ---------------------------------------------------------- | ----------------------------------------------- |
| `POST`   | `/providers/:provider/start`                               | create an attempt; return the authorization URL |
| `GET`    | `/provider-attempts/:attemptId`, `POST` `.../cancel`       | read or cancel an attempt                       |
| `GET`    | `/v1/control/providers/:provider/callback`                 | consume the callback; continue provisioning     |
| `GET`    | `/accounts`                                                | list provider accounts                          |
| `POST`   | `/accounts/:id/disable`                                    | disable an account at once                      |
| `POST`   | `/accounts/:id/reconnect`, `/rotate`                       | authorize again for the same account            |
| `POST`   | `/accounts/:id/credential-rotations`, `/revoke-credential` | rotate to a supplied secret; revoke             |
| `POST`   | `/accounts/:id/default-for-provider`                       | make the account the provider default           |
| `GET`    | `/accounts/:id/resources`, `/file-resources`               | discover resources (`POST .../refresh`)         |
| `DELETE` | `/accounts/:id`                                            | remove a disabled, unused account               |

Slack channel routing has its own routes under `/slack-routing`.

### Attempt, OAuth state and browser completion

Each browser authorization has one server-created
`provider_connection_attempt` with `purpose` `connect`, `reconnect` or
`rotate`. One open attempt is allowed for each Organisation, provider and
existing account. D1 `CHECK` constraints make each state carry exactly its
own fields.

```text
created -> authorizing -> callback_received -> provisioning -> connected
any open state -> cancelled | failed | expired
```

Each state adds its own fields, for example `provider_state_id`,
`provisioning_phase`, `integration_account_ids` or `failure_reason_code`.
`connected`, `cancelled`, `failed` and `expired` are terminal.

`provider_authorization_state` stores the state as a hash, bound to the
attempt, Organisation, provider, environment, user, portal subject hash and
return path, with the PKCE verifier when the family needs one. The state is
consumed once, with the hash of the callback code, and is invalidated by
cancellation and completion. It lives 10 minutes
(`SHORT_PROVIDER_STATE_TTL_MS`,
[`authorization.ts`](../../foundation/connections/provider-adapters/authorization.ts)).
A repeated callback returns the terminal attempt. A different code after
consumption fails with `provider_state_replayed`. A valid callback after the
portal session expired can still finish provisioning.

The callback page has a strict CSP and holds no credential. Once a second, it
sends `pantry.provider-attempt.completed` to `window.opener` (exact portal
origin) and on the `BroadcastChannel` `pantry-provider-attempt`, which works
when Cross-Origin-Opener-Policy severs the opener. It closes after
`pantry.provider-attempt.ack`. The portal listener
([`pages/settings.tsx`](../../apps/portal/src/pages/settings.tsx)) ignores
unknown attempt IDs and refreshes the server projection. Completion depends on
the server attempt, so a lost message loses no progress.

### Connection and account identity

`provider_connection` records the shared grant: `source_kind` (`built_in`),
provider, environment, `provider_subject_id`, `auth_mode`
(`shared_pantry_app`, `api_key` or `webhook_secret`), credential generation,
`granted_scopes` and, for Gmail, the `authorization_product` (`standard`,
`full_mailbox_pilot` or `send_only`). Its lifecycle is `connecting`, `active`,
`reauth_required`, `disabled` or `revoked`.

`integration_account` records each provider resource of the grant, with its
`capability_set`, `audience_policy`, `retention_policy` and
`is_default_for_provider`. Its lifecycle is `connecting`, `pending_activation`,
`active`, `degraded`, `reauth_required`, `disabled` or `revoked`. A built-in
account is unique on
`(organisation_id, provider, provider_account_id, account_kind)` and keeps its
identity across reconnect and rotation. An account or mailbox that is already
claimed fails with `provider_account_already_claimed`.
`provider_credential_generation` holds each generation as `staged`, `active`,
`superseded`, `revoked` or `failed`, with one `active` generation for each
connection.

### Provisioning and observation

`provider_provisioning_attempt` (`running`, `succeeded`, `failed_retryable`,
`failed_terminal`) runs these phases:

```text
discovering_identity -> persisting_credential -> discovering_accounts
  -> reconciling_webhooks -> discovering_resources -> verifying_connection
  -> finalizing
```

Each phase writes one `provider_provisioning_receipt` before it advances, and
a retry resumes from the receipts. The credential is stored before an account
becomes active. A failed attempt leaves no account active.

`provider_manifest` holds the desired state for each provider, version and
environment: required and optional scopes, webhook registrations and discovery
capabilities. An observation writes `provider_manifest_observation` with
`healthy`, `degraded` (missing optional capabilities and repair actions),
`blocked` (reason code) or `observation_unsupported`. An unhealthy observation
moves an `active` account to `degraded`, and a healthy one clears it.
`observation_unsupported` changes nothing
([`observation.ts`](../../areas/integrations/server/provider-lifecycle/observation.ts)).

Provider notes:

- **Slack** authorizes the shared Pantry application. Event subscriptions belong
  to that application, not to each Organisation. The server validates the
  channel selection.
- **WhatsApp** activates only an owner-selected phone number.
  [Plan 29](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/plan-29-organisation-agent-email-mailboxes.md) owns Gmail
  mailbox use and [Plan 32](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/plan-32-whatsapp-customer-support.md) WhatsApp
  messages.

### Discovery and the default account

A discovery query creates a `provider_resource_snapshot`
([`provider-resource.ts`](../../foundation/connections/data/provider-resource.ts)).
Each `provider_discovered_resource` has a canonical ID, provider IDs, a label,
an access state, a provider revision and a kind. A `provider_resource_cursor`
is stored as a hash, bound to the Organisation, account, snapshot and query,
and expires. Before the portal stores a selected resource, the server reads it
again, checks ownership and access, and records the provider revision.

At most one account for each provider and environment has
`is_default_for_provider = 1`. The field names Pantry's default, not a provider
concept. A change through `default-for-provider` is a serialized mutation. It
writes `provider_default_account_history` with the new `configuration_version`
and invalidates [readiness](./onboarding.md#readiness). The previous default
stays connected.

### Reconnect, rotation, disable and removal

- **Reconnect** keeps the account's bindings and its last healthy credential
  until the new generation is proven.
- **Rotation** stores a new generation, verifies it, switches the active
  generation in one step and revokes the old one
  ([`provider-credential-cutover.ts`](../../workers/platform/src/provider-credential-cutover.ts)).
- **Disable** sets the account to `disabled` before it returns. Ingress,
  egress, tools and activation dependencies stop at once. Provider cleanup is
  asynchronous and visible.
- **Removal** needs a disabled account that is not the default, is not in use
  and has no open attempt
  ([`account-removal.ts`](../../areas/organisation/server/data/account-removal.ts)).
  It writes a `provider_account_tombstone` with a hash of the provider account
  ID.

`provider_account_cleanup`
([`cleanup-reconciliation.ts`](../../areas/integrations/server/provider-lifecycle/cleanup-reconciliation.ts))
moves through `pending_provider_cleanup`, `running_provider_cleanup`,
`retry_scheduled`, `manual_action_required` and `completed`. A job runs under a
two-minute lease, and retries back off from 30 seconds to one hour. After five
attempts or a permanent failure, it becomes `manual_action_required` with the
provider's instruction code.

Reason codes such as `provider_scope_missing` or
`provider_webhook_unhealthy` come with a retry, settings or reconnect action,
or a support correlation ID. Provider error text stays in redacted
diagnostics.
