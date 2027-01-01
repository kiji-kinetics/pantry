# INT-01 — Integrations and connectors

An Organisation in Kiji Pantry connects outside services through built-in providers. A
provider, such as Gmail, Slack or Square, connects through OAuth (or Meta Embedded
Signup) to the shared Pantry application of that provider. A connection gives
integration accounts, and grants on them give capabilities to people and Sous Chef
agents. Providers send callbacks and webhooks to the public origin
`https://pantry.kiji.sh`. Slack sends its events and interactions to
`slack.pantry.kiji.sh`.

## What it does

### Built-in providers

`PROVIDER_ADAPTERS` (`areas/integrations/server/provider-adapters/catalogue.ts`) is the one
registry of provider behavior. Each entry gives the data classes, the capability IDs, the
connection family, the onboarding adapter, `completeConnection`, `observe`, `remove` and
`manualActionInstruction`. Some shared code still branches on a provider name, for
example for the Gmail product, the Square environment and the form of a supplied secret.
`ActiveIntegrationProvider` (`data/integration-provider-directory.ts`) holds five
providers:

| Provider       | Family          | Data class  | Capability IDs                                | Manual instruction if removal fails    |
| -------------- | --------------- | ----------- | --------------------------------------------- | -------------------------------------- |
| `gmail`        | OAuth, PKCE     | `mail`      | Mailbox read, reply and operational proposals | `revoke_gmail_access_in_google`        |
| `google_drive` | OAuth, PKCE     | `files`     | `file.read`                                   | `revoke_google_drive_access_in_google` |
| `slack`        | OAuth           | `messaging` | Slack message proposal                        | `remove_slack_app_in_slack`            |
| `square`       | OAuth           | `payments`  | None                                          | `revoke_square_access_in_square`       |
| `whatsapp`     | Embedded Signup | `messaging` | WhatsApp support read and reply               | `remove_whatsapp_access_in_meta`       |

Google Drive is the only file provider. Gmail asks for one of two products
(`mail/gmail-authorization.ts`): `full_mailbox_pilot` (`gmail.readonly`,
`gmail.compose`) or `send_only` (`gmail.send`). Before a start,
`providerConfigurationIsValid` checks the client ID and secret of the provider.

### Connect, callback and the popup

1. An admin starts a connection. Pantry makes one `provider_connection_attempt`
   (`purpose` `connect`, `reconnect` or `rotate`) and returns the authorization URL. One
   open attempt is allowed for each Organisation, provider and existing account
   (`idx_provider_attempt_open`).
2. `provider_authorization_state` keeps only a hash of the OAuth state. The row binds
   the attempt, Organisation, provider, environment, user, portal subject hash, nonce
   hash and return path, and the PKCE verifier when the family needs one.
3. The provider sends the browser to `GET /v1/control/providers/:provider/callback`.
   The callback consumes the state one time and stores the hash of the code. A repeated
   callback returns the attempt. Another code fails with `provider_state_replayed`.
4. The callback page holds no credential and has a strict CSP (`default-src 'none'`).
   Every second it sends `pantry.provider-attempt.completed` to `window.opener` at the
   exact portal origin and on the `BroadcastChannel` `pantry-provider-attempt`, which
   works when Cross-Origin-Opener-Policy cuts the opener. It closes after
   `pantry.provider-attempt.ack`. With no opener and no ack after 4 s, it goes back to
   the Portal. The Portal listener (`features/integrations/provider-authorization.ts`)
   acknowledges each valid message from its own origin, also for an attempt that it did
   not start. It handles each attempt ID one time and reads the server state again, so
   a lost message loses no progress.

```text
created -> authorizing -> callback_received -> provisioning -> connected
any open state -> cancelled | failed | expired
```

### Provisioning, accounts and observation

- `provider_provisioning_attempt` (`running`, `succeeded`, `failed_retryable`,
  `failed_terminal`) runs the phases `discovering_identity`, `persisting_credential`,
  `discovering_accounts`, `reconciling_webhooks`, `discovering_resources`,
  `verifying_connection` and `finalizing`. Each phase writes one
  `provider_provisioning_receipt` before it advances, and a retry resumes from the
  receipts. The credential is stored before an account becomes active.
- `provider_connection` is the shared grant. `integration_account` is each provider
  resource of the grant, with its capability set and its audience and retention
  policies. A reconnect or a rotation that returns another provider account ID fails
  with `provider_account_ineligible` (`verifyExistingAccountIdentity`). An account or a
  mailbox that is already claimed fails with `provider_account_already_claimed`.
- An observation writes `provider_manifest_observation` (`healthy`, `degraded`,
  `blocked`, `observation_unsupported`) against `provider_manifest`. An unhealthy result
  moves an `active` account to `degraded`. A healthy result clears only the reason
  `provider_manifest_unhealthy` (`provider-lifecycle/observation.ts`). Slack, Square
  and Google Drive observe; the others are unsupported.
- A discovery read makes a `provider_resource_snapshot`. Before Pantry stores an access
  grant on a Google Drive file (scope kind `gdrive_file`), `validateFileGrantTarget`
  (`context/files/grant-validation.ts`) reads the file from Google again. A file that
  it cannot read fails with `provider_resource_not_accessible`.
- At most one account for each provider and environment is the default. A change
  writes `provider_default_account_history`.

### Reconnect, rotation, disable and removal

- **Reconnect** and **rotate** start a new attempt for the same account. The old
  credential stays in use until the new generation is proven.
- A `disabled` account whose connection is `revoked`, as after the archive cleanup and
  a restore (ORG-01), reconnects through a new `provider_connection` with credential
  generation 1 (`accountAllowsCredentialMutation`, `createConnectedIntegration`). A new
  connect of the same provider account does the same. The account keeps its
  `integration_account_id`, so its settings and a commerce system selection stay. The
  revoked connection stays as history. Any other `revoked` connection does not
  reconnect. No provider takes a supplied secret since Refactor 19 removed Shopify,
  Airtable and Notion, so Pantry has no command for one: a new credential comes
  through Reconnect.
- **Disable** (`integration_account.disable`) sets the account to `disabled` before it
  answers. Ingress, egress, tools and readiness stop at once. The Slack connection of a
  stopped account stops with it. Only a new sign-in of a person starts the account again.
  Provider cleanup is a separate job.
- **Removal** (`integration_account.remove`) stops the account first, then removes it, in
  one step. An open attempt refuses it (`provider_attempt_in_progress`,
  `data/account-removal.ts`). Removal releases the channels of a Slack account and writes a
  `provider_account_tombstone` with a hash of the provider account ID.
- `provider_account_cleanup` moves through `pending_provider_cleanup`,
  `running_provider_cleanup`, `retry_scheduled`, `manual_action_required` and
  `completed`. After five attempts or a permanent failure, it is
  `manual_action_required` with the instruction code of the provider.
- The 15-minute cron (`integration-gateway.ts`) runs, for each Organisation, the repair
  of an interrupted credential cutover, the cleanup jobs and the observations.

### What an agent reads of the connections and the Vault

An agent reads these records for the person who asks (FND-12). Each read is open to a
viewer, as its page is, and changes nothing.

- `ai_models_read` gives the model account that answers for the shop, and the state of the
  ChatGPT and the Claude account. It says that a sign-in is open, and leaves out the key,
  the sign-in address and the code.
- `slack_routing_read` gives the workspaces, the channels that belong to the shop, who
  added each one, and the effort of the Slack answers. It gives no message.
- `account_resources_read` gives what the last refresh found in one account, for example
  the channels of Slack or the locations of Square. It gives the first 50 names, with a
  search by name, and says if more exist. The account ids come from
  `integration_accounts_read`.
- `integration_accounts_read` gives each account as the Integrations page shows it: the
  service, the name, the state, if it is the main account of its service, and the id that
  an operation on the account needs. It gives no credential.
- `slack_direct_messages_read` says, only to the person who asks, which shop answers that
  person's direct messages in each Slack workspace. `goTo` is `here`,
  `another_organisation`, `not_chosen` or `not_linked`. It does not name the other shop.
- `vault_items_read` gives the name, the kind and the dates of each item, and the store. It
  leaves out the user name, the password, the sites and the contact details.
- `vault_events_read` gives what happened to the items, when and by whom. It gives no value.

## Contracts

- Regional D1 (`workers/platform/migrations-regional/0001_current_schema.sql`).
  `foundation/connections` owns `integration_account` and the attempt, state,
  provisioning, connection, generation, default, observation, resource and webhook
  `provider_*` tables. `areas/integrations` owns `provider_account_cleanup`
  and `custom_connector`. `areas/organisation` owns
  `provider_account_tombstone` (`scripts/layers.json`).
- Global D1 (`workers/platform/migrations-global/0001_current_schema.sql`).
  `areas/organisation` owns `provider_manifest`.
- `provider_connection`: `source_kind` (`built_in`), `auth_mode`
  (`shared_pantry_app`, `api_key`, `webhook_secret`), `granted_scopes`, the Gmail
  `authorization_product`, and `lifecycle` (`connecting`, `active`, `reauth_required`,
  `disabled`, `revoked`). `integration_account.lifecycle`: `connecting`,
  `pending_activation`, `active`, `degraded`, `reauth_required`, `disabled`, `revoked`.
- `custom_connector` is empty, and no code reads or writes it. It stays because
  `provider_connection` and `integration_account` name it in a foreign key, and only a
  rebuild of those tables can remove it. For the same reason, the `CHECK` lists of the
  provider and kind columns keep old values, such as `custom_api`, `airtable`, `notion`
  and `dropbox`. No code writes these values.
- Modules: `provider-adapters/`, `provider-workflows/`, `provider-lifecycle/` and
  `integrations/contract/` (the public provider contracts). Portal:
  `areas/integrations/ui/features/integrations/`.

Connection routes (`control/routes/integrations.ts`) are under
`/v1/control/organisations/:id`, except the callback:

| Route                                                             | Role          | Purpose                                       |
| ----------------------------------------------------------------- | ------------- | --------------------------------------------- |
| `POST /providers/:provider/start`                                 | Admin         | Make an attempt; return the authorization URL |
| `GET /provider-attempts/:a`; `POST …/cancel`                      | Viewer; admin | Read or cancel an attempt                     |
| `GET /v1/control/providers/:provider/callback`                    | The provider  | Consume the state; continue provisioning      |
| `GET /accounts`; `GET /accounts/:id/resources`                    | Viewer        | Accounts; discovered resources                |
| `POST /accounts/:id/reconnect`, `/rotate`                         | Admin         | A new sign-in for the same account            |
| `POST /accounts/:id/revoke-credential`; `GET /credentials`        | Admin         | Revoke; the credential inventory              |
| `GET /accounts/:id/file-resources`, `/google-drive-picker-config` | Admin         | Files, Drive Picker settings                  |
| `GET /slack-routing`; `POST …/disconnect`                         | Viewer; admin | Slack routing; disconnect a workspace         |

| Capability (`authorization/capability-catalogue.ts`)       | Target          | Policy modes      |
| ---------------------------------------------------------- | --------------- | ----------------- |
| `integration.discovery.read`: redacted connection metadata | Platform        | Enabled, disabled |
| `file.read`: read a granted Google Drive file              | `file_resource` | Enabled, disabled |

| Agent tool (`agent-tools/integrations/integrations.ts`) | Capability                      | Effect | What it does                                                             |
| ------------------------------------------------------- | ------------------------------- | ------ | ------------------------------------------------------------------------ |
| `integration_list`                                      | `integration.discovery.read`    | Read   | Connection metadata, never provider content                              |
| `google_profile_read`                                   | `commerce.entity_plane.context` | Read   | The shop's Google Business Profile beside Pantry's shop facts (Plan 105) |

Each change of a connected account is an operation (FND-12), in
`areas/integrations/server/operations/`. The page and the agent use the same one.

| Operation                               | Level | Capability                    | What it does                                                                                   |
| --------------------------------------- | ----: | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `integration_account.disable`           |     3 | `integration.account.change`  | Stops the account. The card names it and says what stops to work                               |
| `integration_account.remove`            |     3 | `integration.account.change`  | Stops the account and deletes it from Pantry. The card also says what Pantry deletes           |
| `integration_account.default_set`       |     2 | `integration.account.change`  | Makes it the main account of its service. The outcome holds the account before                 |
| `integration_account.resources_refresh` |     2 | `integration.account.change`  | Reads the channels, locations or folders from the provider again. The same list writes nothing |
| `slack_channel.bind`                    |     3 | `integration.slack.change`    | Gives a channel of the workspace to this shop. Pantry must see the channel in its list         |
| `slack_dm.choose`                       |     2 | `integration.slack.change`    | The shop that answers the direct messages of the person who asks. It changes no other person   |
| `slack_effort.set`                      |     2 | `integration.slack.change`    | The effort of the answers in Slack (FND-04)                                                    |
| `ai_model.select`                       |     3 | `integration.ai_model.select` | The connected AI account that answers for the shop (FND-04)                                    |
| `jev_feature.set`, `jev_paid_use.set`   |  2, 3 | `jev.features.manage`         | The Jev switches, and the paid use (ORG-02)                                                    |

- A connect, a reconnect, a key and a secret stay with a person on the page. No operation
  and no tool takes one, and a card tells the person where to connect again.
- A channel that another shop uses is refused (`slack_channel_default_conflict`): that shop
  removes Slack first.
- The journey `integration-operations` proves the steps. An owner stops Slack by its name
  from a chat, and the next message in Slack gets no answer.

Pantry reads the Google Business Profile when a person opens the Google Maps sheet or asks
the agent, at most one time in an hour, and writes nothing to Google. A Worker with no OAuth
client for the profile has the state `not_configured`. An answer 403 or 429 means that Google
has not approved the Google Cloud project of Kiji, and the state is `waiting_for_google`. In
both states the sheet gives the values to copy by hand.
[Plan 105](../../../plan-105-google-maps-agent.md) holds the application and the write.

The connection to the Google Business Profile has two operations, in
`areas/integrations/server/operations/google-profile.ts`. An admin asks for each, and
the agent needs the capability `integration.google_profile.change`.

| Operation                     | Level | What it does                                                                             |
| ----------------------------- | ----: | ---------------------------------------------------------------------------------------- |
| `google_profile.location_set` |     2 | Chooses which location of the Google account is the shop, in the state `choose_location` |
| `google_profile.disconnect`   |     3 | Gives the access back to Google, removes the stored credential and forgets the profile   |

- `google_profile_read` lists the locations of the account in the state
  `choose_location`, so the agent can name one. The same choice again writes nothing.
- A disconnect waits for an owner or an admin, also when an admin asked the agent. A
  second disconnect finds no connection and asks Google nothing.
- The sign-in with Google (`POST …/google-profile/start` and its callback) stays a route:
  a person signs in on the page, and no operation starts a connection.
- The journey `google-profile` proves both: the page choice, the refusals, and the
  disconnect that the agent asks for and an admin allows.

## Rules and limits

| Action                                                                               | Viewer and operator | Admin and owner | Agent                 |
| ------------------------------------------------------------------------------------ | ------------------- | --------------- | --------------------- |
| See accounts, attempts, resources, Slack routing                                     | Yes                 | Yes             | The reads, no attempt |
| Select the Organisation for the person's own Slack DMs, with a linked Slack identity | Operator            | Yes             | `slack_dm.choose`     |
| Disable or remove an account, make it the main one, refresh its list, bind a channel | No                  | Yes             | The operations above  |
| Start, cancel, reconnect or rotate a connection, or revoke a credential              | No                  | Yes             | No                    |
| See the credential inventory and file resources                                      | No                  | Yes             | No                    |

| Limit                               | Value                        | Constant                                                                           |
| ----------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------- |
| OAuth state                         | 10 minutes                   | `SHORT_PROVIDER_STATE_TTL_MS`                                                      |
| Resource cursor, page               | 10 minutes, 50 rows          | `CURSOR_TTL_MS`, `PAGE_SIZE` (`data/provider-resource.ts`)                         |
| Cleanup lease, retry wait, attempts | 2 minutes; 30 s to 1 hour; 5 | `PROVIDER_CLEANUP_LEASE_MS`, `…_RETRY_BASE_MS`, `…_RETRY_MAX_MS`, `…_MAX_ATTEMPTS` |
| Change pages of one Drive file run  | 20 pages of 1,000 changes    | `DRIVE_CHANGE_PAGES_PER_RUN`; the next run continues at the stored page token      |

### The public origin and the provider callbacks

The Platform Worker `pantry` has one custom domain, `pantry.kiji.sh`
(`workers/platform/wrangler.jsonc`). `PANTRY_PUBLIC_ORIGIN` and
`PANTRY_OAUTH_CALLBACK_ORIGIN` are `https://pantry.kiji.sh` in production and
`https://localhost:3003` locally. A provider redirect URI is
`<PANTRY_OAUTH_CALLBACK_ORIGIN>/v1/control/providers/<provider>/callback`. A provider
webhook address uses `PANTRY_PROVIDER_INGRESS_ORIGIN` first; only the local profile sets
it, for a webhook tunnel. A change of an origin or a callback path is a release of its
own: add each new callback at each provider first (Plan 91, Plan 93).

| Path on `https://pantry.kiji.sh`                                 | Provider                                        | Owner     |
| ---------------------------------------------------------------- | ----------------------------------------------- | --------- |
| `/v1/control/providers/:provider/callback`                       | The five providers                              | This spec |
| `/slack/install`, `/slack/install/start`                         | Slack app install                               | This spec |
| `/v1/control/auth/google/callback`                               | Google sign-in                                  | FND-06    |
| `/hook/commerce/:org`                                            | The commerce engine                             | COM-01    |
| `/hook/email/google`, `/hook/whatsapp`                           | Gmail watch through Pub/Sub; WhatsApp Cloud API | INB-01    |
| `/slack/events`, `/slack/interactions` on `slack.pantry.kiji.sh` | Slack, to the Slack ingress Worker              | FND-03    |

**Google.** One client ID serves sign-in, Gmail and Drive in the `local` and `production`
profiles. `GOOGLE_OIDC_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_ID` and `GDRIVE_OAUTH_CLIENT_ID`
name it in the Worker vars, and each has its own `*_CLIENT_SECRET` secret.
`GDRIVE_PICKER_APP_ID` is the project number, and `GDRIVE_PICKER_API_KEY` is a secret.
The Google console holds the client name, the key limits and the redirect URIs;
[Google OAuth clients](../../../integrations/google-oauth.md) lists them. A Gmail or
Drive token stays bound to its client, so a new client ID needs a reconnect.

- **Information flow** (FND-07): a WhatsApp reply reaches outside the Organisation, so
  internal content needs approval before it goes to the customer. No capability of a
  provider writes to another company's service, so `OTHER_SERVICE_CAPABILITIES` is
  empty.
- **Secrets**: a client secret never goes into Portal variables, Git or documents. A
  provider token never goes into a prompt, a transcript or generated code.
- **Out of scope**: model route sign-ins (FND-04), the merchant binding of the commerce
  engine (COM-02) and payments (COM-04).
- **Neighbours**: FND-03 (Slack ingress, Connectors), FND-05 (messages, attachments
  and context), FND-06 (sign-in, the action ledger, step-up), FND-08 (credential
  values), FND-09 (the tool and capability catalogues), FND-01 (placement), COM-03
  (Square commerce), INB-01 (mailbox and WhatsApp use), ORG-01 (readiness).

## Open work

- Refactor 19 removed custom connectors, Airtable, Notion, Dropbox and Discord.
  `wrangler.jsonc` keeps the class `CustomConnectorFetchContainer` as a tombstone
  (`"state": "deleted"`) until a later release deletes its namespace.

- `workers/platform/wrangler.jsonc` has only the `local` and `production` profiles.
  Staging has no Wrangler profile.
- [Google OAuth clients](../../../integrations/google-oauth.md) records these settings
  outside the code. Google has not verified the Gmail scopes, so a Gmail or Drive
  connect shows the "unverified app" screen and counts against the 100-user cap. The
  local Gmail push topic has no subscription. Separate clients for each environment and
  a dedicated administrative Google account do not exist.
- Plan 91 records that the Meta (WhatsApp)
  registration keeps its old name and addresses until Meta's business verification
  passes, and that its Graph API answers "API access blocked".

## Sources

- [Integration architecture](../../../architecture/integrations.md) and
  [Google OAuth clients](../../../integrations/google-oauth.md). Where they differ from
  the code, this spec follows the code. Background:
  Plan 91 (the provider registrations) and
  [provider callback origins](../../../runbooks/provider-callback-origins.md).
- Archive plans that the sources name (they give no evidence links):
  [Plan 29](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/plan-29-organisation-agent-email-mailboxes.md)
  and
  [Plan 32](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/plan-32-whatsapp-customer-support.md).
- E2E journeys in `workers/platform/tests/e2e/`: `providers-connection.test.ts`
  (with the archive, cleanup, restore and reconnect of a selected shop) and
  `reads-integrations.test.ts` (what an agent reads).
