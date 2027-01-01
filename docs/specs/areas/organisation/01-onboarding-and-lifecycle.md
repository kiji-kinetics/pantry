# ORG-01 — Onboarding and lifecycle

Kiji Pantry makes each Organisation itself, with no outside account. A signed-in person
names the Organisation in the **Set up Kiji Pantry** dialog and becomes its owner. The
Organisation then starts in the lifecycle `configuring`. A Slack install for an unknown
workspace also makes an Organisation, with no owner, in `active`. An admin connects
Slack and a commerce system, saves one setup, reads the readiness assessment and starts
the activation. The `OrganisationActor` runs the activation in six checkpointed steps,
and the Organisation becomes `active`. An admin can archive the Organisation and restore
it for 30 days. After that time, or after an owner deletes it, a scheduled run purges
it. Setup, activation, archive and restore each have a mutation receipt, audit rows and
typed events. Delete has a receipt and an audit row, and no event. The scheduled purge
moves have no receipt and no audit row. Support tools read this state, and they change
it only through the same domain functions.

## What it does

### Sign-up

Google sign-in makes the `app_user` row and a control session (FND-06). The
Organisations page shows a **Set up Kiji Pantry** button to each person, also to a
person who has Organisations. A click opens the dialog. A saved setup record opens the
dialog with no click. The dialog has a segmented bar with `aria-current="step"` on the
current segment. The step names are text for screen readers only:

1. **Organisation.** One field of at most 120 characters. An empty name sends nothing.
2. **Prepare.** `POST /v1/control/organisations` with `{ operationId, name }`. The route
   answers when the Organisation exists, so the Portal does not poll. The Portal then
   reads the session again. When the session lists the Organisation, the Portal removes
   its setup record.
3. **Jev.** The optional step of ORG-02. One choice turns on three switches, or the
   person selects **Skip**. A refusal of one switch does not block the setup. A reload
   in this step does not resume the setup.
4. **Done.** The person reaches this step after **Skip** or **Continue**.

The Portal keeps the request in `sessionStorage` under
`pantry:account-onboarding:<userId>`. While this record exists, a reload, a retry or a
new sign-in sends the same `operationId`, the idempotency key of the route. A repeat
answers with the first Organisation, also after the person reached the owner limit.

A failure replaces the body of its step with a heading, a reason, an action and the
error code, if the server sent one:

| Cause                                               | Heading                                   | Action                                |
| --------------------------------------------------- | ----------------------------------------- | ------------------------------------- |
| The session ended                                   | Your session has ended                    | Sign in again                         |
| The browser cannot keep the setup record            | Pantry cannot keep this setup             | Try again                             |
| `organisation_owner_unverified`                     | Pantry needs a verified email             | Sign in with another account          |
| `organisation_limit_reached`                        | You cannot own more organisations         | Close                                 |
| `idempotency_key_conflict`                          | This setup changed                        | Start again, with a new operation id  |
| `authority_unavailable`, another error or no answer | The setup stopped                         | Try again, with the same operation id |
| The session does not list the Organisation          | Your organisation is not in your list     | Check again                           |
| The session read failed                             | Pantry cannot read your organisation list | Check again                           |

`organisation_create_invalid` returns to the name field and shows its message. This
refusal, `organisation_owner_unverified`, `organisation_limit_reached` and
`idempotency_key_conflict` remove the setup record, because the same request cannot
succeed.

### Creation

`createOwnedOrganisation` (`organisation-access/creation.ts`) makes the Organisation:

- The owner must have the issuer `https://accounts.google.com` and a verified email.
- The environment is `production` when `PANTRY_DEPLOYMENT_PROFILE` is `production`, and
  `development` on every other deployment. A request with `purpose: "test"` makes a
  `development` Organisation on any deployment. Only an email on the Worker secret
  `PANTRY_TEST_ORGANISATION_OWNERS` may send it. The Portal has no control for it.
- The Organisation goes to the deployed cell nearest to the person, as at a Slack
  install (`selectOrganisationHomePlacement`, FND-01). A person cannot select a cell.
- A person owns at most 5 Organisations whose status is `active`, in all cells. An
  archived Organisation does not count. A test Organisation counts.

`bootstrapOrganisation` (`data/control-plane.ts`) first reserves the Organisation, its
placement and a receipt (status 202) in the global database. Then one regional batch
writes the `organisation` row (plan `beta`), the default workspace, the placement, the
owner `person` and `owner` grant, the Base Project, `organisation_onboarding`
(`configuring`, `read_and_propose`, configuration version 1), the access defaults, one
audit row and the events `organisation_created`, `onboarding_started` and
`onboarding_stage_completed`. A failed batch makes no Organisation. Last, the request
activates the global placement and publishes the receipt (status 201).

The Slack OAuth callback is a second path, and it needs no control session. With a valid
signed state, it makes an Organisation for a workspace that has no `slack_installation`
row for this app and environment (`slack-ingress/install.ts`, `data/organisation.ts`).
The id is `organisation_<teamId>`. The Organisation has no owner, the lifecycle `active`,
the environment `development` and the activation receipt id `system-install:<id>`.

### Setup

- The catalog has the policy template `commerce_operator` and the cue presets
  `observe_commerce`, `commerce_operator` and `proactive_triage`, each at version 1.
- The operation `organisation_setup.save` takes the Slack channel: `workspaceId` and
  `channelId`. The Integrations page first adds the channel to the shop (INT-01), and the
  step refuses a channel that is not in the list of the shop. The capability profile
  (`read_and_propose` or `approved_provider_writes`) and the cue preset stay as they are. A
  new shop has the preset `commerce_operator`. The workspace needs an active Slack account with a Slack surface in the
  environment. The channel must be `accessible` in a resource snapshot of that account
  (`provider_resource_not_accessible`). The check takes the newest snapshot where the
  channel is `accessible`, so an old snapshot passes when a newer one says otherwise.
- `selectSetupTemplates` (`data/onboarding.ts`) writes one batch: the two
  `organisation_setup_snapshot` rows, the selection, the destination, the Slack channel
  row, the access defaults with a grant for the channel, the receipt, the audit row and
  the events `setup_saved`, `onboarding_stage_completed` and `readiness_invalidated`.
  The policy has `highStakesWrites` `approval_required` for `approved_provider_writes`.
- A save raises the configuration version. A save of the same channel writes nothing. An
  `active` Organisation that has a channel refuses another one (`setup_finished`): more
  channels are added in the Slack section. A save in `active` with no channel moves the
  Organisation back to `configuring`, so it must activate again. Any other lifecycle
  answers `shop_state`. A save does not need a commerce system.

### Readiness

An assessment is `blocked` or `ready`. It has a `readiness_version`, a `readiness_hash`
and the `configuration_version` that it used. Each new assessment writes one
`organisation_readiness_assessment` row and the event `readiness_assessed`.

| Check                                                                                                                       | Blocker                                           |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| One active owner                                                                                                            | `owner_missing`                                   |
| An active placement in the environment of the Organisation                                                                  | `placement_missing`                               |
| An active Slack account with a Slack surface                                                                                | `communication_connection_missing`                |
| The destination channel is `accessible` at the saved revision in a resource snapshot of the account, of any age             | `communication_destination_missing`               |
| A ready commerce system, and its sync is not `syncing`                                                                      | `commerce_system_missing`                         |
| Each checked account has one active credential generation and a resolved credential reference                               | `credential_unresolved`                           |
| Each checked account that is not Slack has a live webhook. Each checked account has a newest manifest observation `healthy` | `webhook_unhealthy`                               |
| No provider connection, account, webhook or credential generation in another environment                                    | `environment_conflict`                            |
| A policy snapshot and a cue snapshot                                                                                        | `policy_snapshot_missing`, `cue_snapshot_missing` |
| The model route resolves (FND-04)                                                                                           | `runtime_admission_unavailable`                   |

- A ready commerce system is Kiji Checkout (`builtin_commerce`) with a commerce binding
  in the environment.
- The checked account is the Slack account of the destination. Other accounts do not
  block activation.
- The stored assessment is a cache. Only a `configuring` Organisation refreshes it. A
  read collects the blockers again. It stores a new version when the set of blockers
  changed, or when the current configuration version has no assessment. A signal that
  reports `unknown` does not vote. An assessment of an old configuration version reads
  as version 0 with the hash `unassessed`. An `active` Organisation reads the assessment
  of its activation receipt. The report `approval_authentication` never blocks
  activation.

### Activation

The operation `organisation.activate` has no input. It resolves the model route first. If
no route resolves, it answers `organisation_model_required`, with a reason such as
`codex_subscription_required`. It then refreshes readiness, with the runtime admission
`available`. A blocker refuses the step with `activation_readiness_stale` and the codes of
the blockers. Then
`OrganisationActor.activateOnboarding` (`actors/organisation/activation.ts`) runs one
serialized command of the Organisation.

- The assessment must be the one that the operation read. It must be the newest assessment
  of the Organisation, and it must name no blocker. It must have the current
  configuration version and the current environment.
  The lifecycle must be `configuring` or `activating`. If not, the answer is 409
  `activation_readiness_stale` with a `reason`: `readiness_assessment_missing`,
  `readiness_assessment_superseded`, `readiness_assessment_blocked`,
  `configuration_changed_since_assessment`, `client_configuration_stale`,
  `assessment_environment_mismatch` or `organisation_lifecycle_incompatible`.
- An attempt is unique for each Organisation and readiness hash, and it holds a lease of
  5 minutes. During a live lease, a press gets 409 `activation_attempt_in_progress`,
  unless its causation id is the lease owner. The causation id comes from the key of the
  press. A press on an active Organisation changes nothing.

| Step        | Phase                  | Work                                                                              |
| ----------- | ---------------------- | --------------------------------------------------------------------------------- |
| `readiness` | `validating`           | Record the readiness version and hash                                             |
| `placement` | `assigning_runtime`    | Write the record of the `OrganisationActor` (`active`, plan `beta`)               |
| `policy`    | `publishing_policy`    | Compile, publish and activate the policy in `POLICY_KV`                           |
| `cues`      | `publishing_cues`      | Write the cue subscriptions of the preset and compile the cue snapshot            |
| `accounts`  | `enabling_connections` | Move `pending_activation` accounts to `active` and mark the first default account |
| `publish`   | `finalizing`           | Mark the attempt ready to complete                                                |

Each step writes an `organisation_activation_step` row, renews the lease and emits
`activation_phase_completed`. A retry skips the completed steps. Each preset gets the
commerce cue `inventory_low_stock`. `commerce_operator`
adds `charge.failed` and `orders/create`. `proactive_triage` also adds
`invoice.payment_failed` and `inventory_levels/update`.

- **Success** writes `organisation_activation_receipt` and
  `organisation_first_operational_task` (kind `observe_recent_commerce`), sets
  `active`, resolves each open support reference and emits `activation_succeeded`,
  `first_task_presented` and `onboarding_stage_completed` (stage `review_activation`).
- **Failure** marks the attempt `failed`, returns to `configuring`, makes a support
  reference and emits `activation_failed` and `support_reference_created`. The codes
  are `activation_policy_failed`, `activation_cues_failed`, `activation_publish_failed`
  and, in a fault journey, `activation_interrupted`. The press answers 409
  `activation_failed` with this code and the support reference.

During activation, the Portal reads the projection with `If-None-Match`, at delays from
500 ms that grow by 1.5 times up to 3 s. It stops when it has seen `activating` and then
another lifecycle, after the first failed read, or when the activate request settles.

The account routes of INT-01 also change the onboarding state. **Disable**
(`…/accounts/:id/disable`, admin) sets the account, its webhooks and, when no other
account uses it, its connection to `disabled`. It raises the configuration version and
emits `readiness_invalidated`. **Reconnect** (`…/reconnect`, admin) starts a new
provider attempt for an `active`, `disabled`, `degraded` or `reauth_required` account.
**Rotate** (`…/rotate`, admin) starts one for an `active` account.

### Logos and tiles

Each organisation and each workspace has a tile on the Organisations page, and each
workspace has a tile in the workspace switcher (`IdentityTile`). The tile shows the logo
that the owner uploaded. With no logo, it shows a gradient whose two hues come from the
organisation or workspace id, so a rename keeps the colours and two organisations almost
never look alike.

- **Change.** The owner opens **··· › Change logo** on the Organisations page. The dialog
  has one row for the organisation and one for each workspace, with **Choose image…** and
  **Remove**. `POST …/logo` and `POST …/workspaces/:workspaceId/logo` take a multipart form
  with the field `logo`. The operation `organisation_logo.remove` removes a logo: it is
  level 2, because no step gives the image back. Only the owner changes a
  logo, as only the owner renames the organisation; another role gets 404.
- **Images.** PNG, JPEG or WebP of 1 MB or less. SVG is refused, because it can carry
  script. The same image again writes nothing.
- **Storage.** R2 (`ARCHIVE`) keeps the bytes under
  `organisation-logos/<organisation>/organisation/<sha256>` and
  `…/workspace/<workspace>/<sha256>`. The regional table `organisation_logo` keeps the
  organisation's digest, and `organisation_workspace.logo_sha256` each workspace's. A new
  logo deletes the old bytes after the row names the new ones. A purge erases both.
- **Read.** The session gives `organisationLogo` with each membership and `logo` with each
  workspace. Each member reads `GET …/logo?v=<sha256>`; with the current digest the answer
  may stay in the browser cache for a year. The answer has `nosniff` and a sandbox policy.
- **Agent.** `organisation_logo_change` (capability `organisation.logo.change`) sets the
  one image of the current chat message as a logo, through the owner's
  own check. `organisation_logo_remove` asks with a card. The model sees an image with no file id, so the tool takes the message's only
  image and refuses a message with none or with two.

### Archive, restore, delete and purge

| Transition                                  | Trigger                                              |
| ------------------------------------------- | ---------------------------------------------------- |
| none → `configuring`                        | `bootstrapOrganisation`                              |
| none → `active`                             | The Slack OAuth callback for an unknown workspace    |
| `configuring`, `active` → `configuring`     | `organisation_setup.save`                            |
| `configuring`, `activating` → `activating`  | `organisation.activate`, or the resume of an attempt |
| `activating` → `active`, or → `configuring` | All steps complete, or a step fails                  |
| `configuring`, `active` → `archived`        | `organisation.archive`, or the automatic archive     |
| `archived` → `configuring`                  | `organisation.restore`, before `purge_after`         |
| `archived` → `purging` → `purged`           | The scheduled run, after `purge_after`               |

- **Archive** first ends a paid plan at Stripe, through the port `planStop` (BIL-01). When
  Stripe does not answer, the step answers `billing_provider_unavailable` and nothing
  changes. One function does this for the step and for the scheduled run (`data/archive.ts`).
  The automatic archive then tries again in its next run. The archive sets `archived_at`, `purge_after` (30 days later) and `organisation.status`
  `deleted`. In the same batch, it disables each account, connection and webhook, and it
  ends the outside apps and their permission (MCP-01). A restore does not bring them back. It
  clears `is_default_for_provider` on each account that it disables, and it writes
  `organisation_archive_cleanup` (`pending_provider_cleanup`) and
  `organisation_archive_tombstone`. The function then deletes the latest policy pointer in
  `POLICY_KV`. The archived Organisation stays eligible for reads until its purge
  (FND-06), so that its owner can see it and restore it.
- **Restore** returns the Organisation to `configuring` with a new configuration
  version and `organisation.status` `active`. It deletes the cleanup row and the
  tombstone. It does not enable the accounts and does not set their default flag again,
  so a former default account can be removed. Before the cleanup, an admin can
  reconnect a `disabled` account on its connection. After the cleanup, its connection
  is `revoked`: a reconnect, or a new connect of the same provider account, gives the
  account a new connection and credential generation (INT-01). The account keeps its
  `integration_account_id` and its settings, and needs no removal. After `purge_after`, after the cleanup reaches
  `purged`, or after the harness erasure starts, restore answers
  `organisation_purge_started`.
- **Delete** (`organisation.delete`, owner) archives an Organisation that is not archived,
  and then deletes it. It sets `purge_after` to now, renames the Organisation to "Deleted
  organisation" and deletes each `service_role_grant` and Project member row. When the
  Organisation has books that are set up (Plan 110), the step refuses with
  `books_archive_required`, before the archive too, until the owner answers after the archive download of the
  books (`POST …/books/archive/release`: `downloaded` or `kept_elsewhere`). An answer
  counts only in the archive where the owner gave it: a restore and a later archive ask
  again. The delete dialog shows the months of the books, a download of each month's pack
  and the two answers.
- **Automatic archive.** Each scheduled run archives, with the reason
  `automatic_inactivity`, an Organisation that is `configuring`, unchanged for 30 days,
  with no `provider_connection` and no connection attempt in the last 30 days.
- **Cleanup.** When no provider account cleanup waits, the run removes the voice Mac
  names. It revokes the Slack connections, the credential generations, the connections,
  the Vault secrets, the voice Macs and the devices (DEV-01). The cleanup row becomes
  `pending_purge`.
- **Purge.** An Organisation whose books are set up (Plan 110) stays archived: the books
  are legal records, and the run does not start the purge until the owner answers after
  the archive download (`organisationBooksHoldPurge`). After `purge_after`, the run moves
  the lifecycle to `purging`. It erases
  the Session Actors and their objects (`organisation_harness_erasure`), each R2
  object of the Organisation (`PURGE_R2_PREFIXES`: attachments, Kitchen runs and
  artifacts, workflow documents, snapshots and exports), the device fleets and the
  WhatsApp Connectors. An export that a relocation or restore journal still names
  stays. It closes the commerce
  merchant and moves shared Slack credentials to an Organisation that still uses the
  workspace. Then one batch moves to `purged` and runs `PURGE_CATALOGUE`
  (the `purge-entries.ts` file of each table owner). Last, the run publishes the directory row and deletes the
  Slack DM selections and thread pins of the Organisation in the global database. The
  handle, the Google accounts and the Slack workspaces are then free for a new
  Organisation.
- **Relocation.** A cleanup or a purge that the `OrganisationActor` admitted before a
  relocation can finish on the `frozen` placement. The regional copy moves the
  lifecycle, event and audit rows to the new cell (FND-01).

### Support and diagnostics

- An activation failure or a provider start or attempt failure makes one
  `onboarding_support_reference` row (`PANTRY-<uuid>`). The projection shows the newest
  open one. A new connected account resolves the references of its provider.
  `GET …/support/:reference` gives the provider, reason, retry state, last phase and
  webhook health of one reference.
- A `control_support_role` (`support_agent` or `support_admin`) looks up cases by
  `supportReference`, `organisationId`, `providerAccount` or `correlationId`. Each
  lookup writes a hashed row to `onboarding_support_access_audit`.
- A `support_admin` runs a reconcile and the actions `invalidate_attempt`,
  `disable_account`, `resume_activation` and `archive_ownerless_legacy_organisation`.
  The last one needs an `active` Organisation with no active member, no commerce
  binding. A `support_admin` also reads the
  harness history and the erasure receipts of an Organisation.

### Scheduled reconciliation

The `*/15 * * * *` cron of the production Worker calls
`runScheduledOnboardingReconciliation` (`onboarding-reconciliation-runner.ts`). It runs
the automatic archive in each cell first. Then, for each Organisation that is not
purged, it publishes a stopped initial placement and the directory row (FND-01). It
reconciles the policy of an `active` Organisation, the credential cutovers, the account
cleanup and the manifests. It releases the held permission decisions and the held
outputs, and it runs the subjects below. It resumes a `running` attempt whose lease
ended, as the first active owner, with the key `activation-reconcile:<attemptId>`. Then
it reconciles the email watches. After the last Organisation, it sweeps the Vault alerts.

| Subject                 | Repair                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `open_attempts`         | Expire connection attempts after `expires_at`                                          |
| `credentials`           | Degrade an active account with no active credential generation                         |
| `accounts`              | Degrade an active account whose connection is not active in its environment            |
| `default_accounts`      | Mark one active default account for each provider and environment                      |
| `setup_snapshots`       | Delete the assessments when the newest one lacks the blocker of a missing setup record |
| `readiness`             | Refresh the assessment of a `configuring` Organisation with `unknown` signals          |
| `archived_organisation` | The cleanup, then the purge, through `OrganisationActor.reconcileArchiveCleanup`       |

An account repair raises the configuration version, so readiness runs again. Only a
subject that repairs something or fails writes an `onboarding_reconciliation_run` row
and `provider_reconciliation_*` events. Most subjects expire, degrade or mark records.
`setup_snapshots` deletes assessments: a saved setup can lack its policy, cue, commerce
system or destination, and an assessment that names each missing record stays.
`archived_organisation` revokes credentials, connections and Vault secrets, and it
purges the Organisation.

### What an agent reads of the Organisation

An agent reads these records for the person who asks (FND-12). Each read is open to a
viewer, as its page is, and changes nothing.

- `organisation_read` gives the name, the handle, the plan, the environment and the setup:
  the stored assessment, its blockers, the next step and the Slack channel of the setup. It
  also gives the workspaces, and says which of them and if the Organisation have a logo. It
  starts no new assessment. No
  time zone is stored on an Organisation.
- `members_read` gives the active members with their roles, and the open invitations with
  their ids. It gives no link of an invitation, and says where a person finds one.
- `access_read` gives the capabilities and who holds each one with the id of the grant, for
  a search or for one person. `access_reason_read` says why one person may or may not use one capability:
  which grant, switch, connection or membership is missing, who holds the capability, and
  which roles can change it. Both use the projection and the explanation of the Access
  page (`access-control/read-model.ts`, `decision-explanation.ts`).
- `ai_budget_read` gives the limits of one run: tokens, time and tool calls. The use of the
  month is in `ai_use_read` for Kiji AI and in `billing_account_read` for Jev (BIL-01).
- `agents_read` gives the agents with their schedules and skills, the areas with their
  records, and the skills of the shop. `agent_read` gives one agent with its whole
  instructions, its places, its permissions, its versions and its open suggestions.
  `agent_skill_read` gives one skill with its text. It gives no text of a sensitive skill.
  The changes are in COM-05.
- `preferences_read` gives the language and the look of Pantry for the person who asks, and
  only for that person. A person who chose nothing gets the defaults, and no row is stored.
- `preferences_set` changes the language, the mode, the theme, the kitchen scene and the
  recipe view for that person (`preferences.set`, FND-12). It writes only the values that
  differ, and the open pages of that person read them again (PRT-01).
- `support_reference_read` says what failed behind one number that starts with `PANTRY-`,
  and whether to try again.

## Contracts

- Regional D1 (`workers/platform/migrations-regional/0001_current_schema.sql`). This
  module owns `organisation_onboarding_selection`, `organisation_setup_snapshot`,
  `organisation_communication_destination`, `organisation_slack_channel`,
  `organisation_readiness_assessment`, `organisation_activation_attempt`,
  `organisation_activation_step`, `organisation_activation_receipt`,
  `organisation_first_operational_task`, `onboarding_support_reference`,
  `onboarding_reconciliation_run`, `organisation_harness_erasure`,
  `organisation_harness_erasure_session`, `organisation_harness_erasure_object`,
  `provider_manifest` and `provider_account_tombstone`. FND-01 (`foundation/tenancy`)
  owns `organisation`, `organisation_onboarding`, `organisation_archive_cleanup`,
  `organisation_archive_tombstone` and `organisation_invitation`. The events and audit
  are `onboarding_event` and `onboarding_audit_event`. Global D1 has
  `control_support_role` and `onboarding_support_access_audit`.
- `organisation_onboarding.lifecycle` is `configuring`, `activating`, `active`,
  `archived`, `purging` or `purged`, and a table CHECK sets the fields of each value.
  `ORGANISATION_LIFECYCLE_MACHINE` (`data/organisation-lifecycle.machine.ts`) is the
  machine, and `data/organisation-lifecycle-moves.ts` writes each move under the fence.
  `organisation_archive_cleanup.status` is `pending_provider_cleanup`, `pending_purge`,
  `purged` or `failed`.
- `packages/contracts/src/types/` holds `OnboardingProjectionV1`,
  `OrganisationOnboardingLifecycle`, `FirstOperationalTask` and the other `Onboarding*`
  types. `packages/control-api/src/organisations.ts` holds
  `readOrganisationCreationRequest` and the one name rule of creation and rename
  (`readOrganisationName`, `ORGANISATION_NAME_MIN`, `ORGANISATION_NAME_MAX`).

`GET …` returns one `OnboardingProjectionV1` (`data/onboarding-projection.ts`): the
revisions, the Organisation, the membership, the steps, the provider accounts, the
operating profile, readiness, activation, `next_action`, `first_task` and
`support_reference`. The steps are `workspace`, `inference`, `commerce`,
`conversations`, `operating_profile` and `review_activation`, each `unavailable`,
`available`, `in_progress`, `action_required` or `complete`. `next_action` is
`perform`, `repair`, `wait` (`retry_after_ms` 1,000) or `done`. Only `connect_slack`
opens a `popup`. The ETag is `"organisation:<id>:revision:<projection_revision>"`, and
a match answers 304.

The routes are in `control/routes/onboarding.ts` and `control/routes/operators.ts`.
`…` is `/v1/control/organisations/:id`. FND-06 has the member and invitation routes.

| Route                                                                  | Role            | Purpose                                        |
| ---------------------------------------------------------------------- | --------------- | ---------------------------------------------- |
| `GET /home-regions`, `GET /setup/catalog`                              | A session       | The placement cells; the templates and presets |
| `GET`, `POST /organisations`                                           | A session       | The memberships; make an Organisation          |
| `GET …`                                                                | Viewer          | The projection, after a readiness refresh      |
| `POST …/onboarding/stage-viewed`                                       | Viewer          | Record `onboarding_stage_viewed`               |
| `GET …/readiness`                                                      | Viewer          | The current assessment, after a manifest check |
| `GET …/support/:reference`                                             | Viewer          | Diagnostics of one support reference           |
| `GET /operator/onboarding`                                             | `support_agent` | Look up onboarding cases                       |
| `POST /operator/organisations/:id/reconcile`, `…/actions`              | `support_admin` | Reconcile now; one support action              |
| `GET /operator/organisations/:id/harness-history`, `…/harness-erasure` | `support_admin` | The harness history; the erasure receipts      |

- Rename, delete, setup, activate, archive, restore and the removal of a logo are
  operations (FND-12), in `operations/organisation.ts`, `operations/setup.ts` and
  `operations/logo.ts`. Each one reads the configuration version itself, and its receipt
  and audit row are as before. Archive, restore and delete are level 4: the person signs in
  again with a passkey or with Google.
- `stage-viewed` needs the `Origin` and the CSRF header (FND-06), and no key or version.
  `POST /organisations` answers `{ ok: true, organisation }`, and `stage-viewed` answers
  `{ kind: "success" }`. Another refusal answers `{ ok: false, error }`. Invalid input
  answers 422, and a missing membership or a low role 404.
- Each event is one `onboarding_event` row with a subject, correlation ids and typed
  `attributes` (`OnboardingEventAttributes` in `data/control-mutation.ts`). The subject
  is a hash, and a readiness event has the literal value `system:readiness`. A lifecycle
  event goes in the batch of its state change.
- Agent tools: an agent proposes a rename, an archive, a delete and the removal of a logo,
  with the capability `organisation.settings.manage`. A person decides on the card. The
  agents stop with an archive, so the chat that asked gets no answer after it. The setup
  and the activation are for people only (`humanOnly: before_live`), because no Portal chat
  runs before the activation. A restore is for people only too.
- To make an Organisation stays a route: an operation runs in an Organisation, and a new
  person has none.
- Other files: `data/organisation-lifecycle.ts`, `data/organisation-purge.ts`,
  `data/onboarding-support.ts`, and `portal.tsx` and `portal-reads.ts` in the Portal.

## Rules and limits

| Action                                         | Viewer                                             | Operator | Admin | Owner | Support                    | Agent |
| ---------------------------------------------- | -------------------------------------------------- | -------- | ----- | ----- | -------------------------- | ----- |
| Make an Organisation                           | Each signed-in person with a verified Google email |          |       |       |                            | No    |
| Read the projection, readiness and diagnostics | Yes                                                | Yes      | Yes   | Yes   | Lookup with a support role | No    |
| Save the setup, activate, restore              | No                                                 | No       | Yes   | Yes   | `resume_activation`        | No    |
| Archive                                        | No                                                 | No       | Yes   | Yes   | Ownerless archive          | Asks  |
| Rename, delete, remove a logo                  | No                                                 | No       | No    | Yes   | No                         | Asks  |
| Disable, reconnect or rotate an account        | No                                                 | No       | Yes   | Yes   | `disable_account`          | No    |

| Limit                                          | Value               | Constant                                         |
| ---------------------------------------------- | ------------------- | ------------------------------------------------ |
| Active Organisations of one owner              | 5                   | `ORGANISATION_OWNER_LIMIT`                       |
| Organisation name, at creation and at a rename | 2 to 120 characters | `ORGANISATION_NAME_MIN`, `ORGANISATION_NAME_MAX` |
| Activation lease                               | 5 minutes           | `ACTIVATION_LEASE_MS`                            |
| Time from archive to purge                     | 30 days             | `ARCHIVE_PURGE_DELAY_MS`                         |
| Idle time before the automatic archive         | 30 days             | `AUTOMATIC_ARCHIVE_IDLE_MS`                      |
| Mutation receipt                               | At least 24 hours   | `MUTATION_RECEIPT_TTL_MS`                        |

- **Lifecycle authority.** `data/organisation-lifecycle-moves.ts` writes each move of
  the lifecycle. A relocation copy and `restoreOrganisationDataArchive` insert the
  `organisation_onboarding` row with its lifecycle in the target cell. The cleanup of an
  inactive cell deletes that row. Support actions use the same domain functions as
  merchant actions.
- **Retention.** No code updates `onboarding_event` or `onboarding_audit_event` rows.
  Only `deleteInactiveRegionalOrganisationData` deletes them, in the retired or
  abandoned cell of a relocation. The purge keeps them, the tombstone, the cleanup row,
  the reconciliation runs and the erasure ledger (`keep` in `PURGE_CATALOGUE`). It
  pseudonymizes the `organisation` row and the provider records.
- **Information flow.** `OnboardingEventAttributes` limits an event to ids, labels (such
  as a stage, a phase or a provider), reason codes, versions and counts. An audit row
  has ids, the operation, the lifecycle values, versions and a reason code. A support
  reference also keeps the HTTP status or the WhatsApp error code of a provider failure,
  and the provider request id.
- **Idle cost.** A run that finds nothing to repair writes no row. A readiness refresh
  writes only when the set of blockers changed or the current configuration version has
  no assessment.
- **Out of scope:** a suspended lifecycle (`suspension_reason_code` and `suspended_at`
  stay NULL), a choice of cell, an email for an invitation, and billing.
- **Boundaries.** FND-01 owns the placement, the execution scope, the directory row and
  `control_mutation_receipt`. FND-06 owns sign-in, sessions, members, invitations,
  roles and request eligibility. FND-04 owns the model routes that readiness checks.
  FND-08 owns the Vault secrets that the cleanup revokes. INT-01 owns provider
  connections, credentials, webhooks and the account routes. The commerce specs own the
  commerce binding and the merchant that the purge closes. DEV-01 owns the device
  revoke at archive. ORG-02 owns the Jev step. PRT-01 owns the Portal shell.

## Open work

- **No failed cleanup.** No code writes `organisation_archive_cleanup.status = 'failed'`.
- **Labels that differ.** The tombstone names the first active owner, also when an admin
  archives. `OrganisationOnboardingLifecycle` has no `purging` or `purged`.
- **Billing** (BIL-01) is closed on every deployment until the Kiji Stripe account exists.
  An archive does not cancel the Stripe subscription of paid Jev use.

## Sources

- [Onboarding architecture](../../../architecture/onboarding.md) and
  Organisation setup flow. Where they differ
  from the code, this spec follows the code. These two documents and Plan 95 name no
  evidence link in the archive, so this spec has none.
- Background: [Plan 95](../../../plan-95-pantry-own-accounts.md). The procedures are in
  the [onboarding operations runbook](../../../runbooks/onboarding-operations.md) and
  the [harness erasure runbook](../../../runbooks/harness-erasure.md). The neighbour
  specs: [FND-01](../../foundation/01-tenancy-and-placement.md),
  [FND-06](../../foundation/06-identity-policy-and-approval.md) and
  [DEV-01](../devices/01-devices.md).
- E2E journeys in `workers/platform/tests/e2e/`: `organisation-operations.test.ts`,
  `organisation-setup.test.ts`,
  `organisation-setup-readiness.test.ts`,
  `regional-onboarding.test.ts`, `new-organisation-first-chat.test.ts`,
  `organisation-archive-access.test.ts`, `organisation-lifecycle-placement.test.ts`,
  `slack-answer-before-archive.test.ts`, `purged-organisation-reclaim.test.ts`,
  `purged-organisation-commerce.test.ts`, `slack-channel-after-deletion.test.ts`,
  `gmail-after-deletion.test.ts`, `whatsapp-erasure.test.ts`,
  `kitchen-files-erasure.test.ts`, `device-fleet-end.test.ts`,
  `reads-organisation.test.ts` and `idle-tenant-cost.test.ts`. The closure suite is
  `pnpm --filter @kiji-kinetics/platform test:onboarding-closure`.
- Browser journey: `scripts/frontend-foundation/portal-account-setup-journey.mjs`, and
  the preview `apps/portal/organisations-preview.html?setup=live`.
