# FND-06 — Identity, policy and approval

Kiji Pantry keeps its own accounts. A person signs in with Google, and a control
session proves that person on each Portal request. Each Organisation has members with
one of four roles, and an admin invites a member with a link. One access check answers
if a person or an automation may act now. A capability catalogue, a policy snapshot and
access grants decide what a Sous Chef turn may do. The action ledger holds the governed
commerce actions, and each one waits for an owner or an admin. An approval in the Portal needs a new Google sign-in, and a Slack card approves
six kinds of action. One read lists the decisions that wait for a person, and one call
records each answer.

## What it does

### Sign-in and control sessions

- A person signs in through Google OIDC with a state, a nonce and a PKCE challenge.
  Pantry checks the signature, the issuer, the audience, the times and the nonce of the
  ID token, and accepts only a verified email.
- Pantry uses a state one time (`oidc_state_consumed`). The `pantry_oidc_state` cookie
  of the callback path must equal the `state` parameter. `returnTo` becomes a path on
  the same origin. A start on another host goes to the public origin first.
- The sign-in writes the `app_user` row and a new `control_session`. Pantry stores only
  a SHA-256 hash of the session token and of the CSRF token. The cookies are
  `pantry_session` (`HttpOnly`) and `pantry_csrf`, both `Secure` and `SameSite=Lax`.
- A session ends 7 days after its last extension and 30 days after its sign-in. Only
  `GET /v1/control/session` and `POST /session/rotate` extend it. The session read
  extends it at most one time an hour, so most reads write nothing.
- The 15-minute onboarding run deletes a session row 30 days after the session ended or
  was revoked, and a sign-in state one day after it ended, used or not. Each delete
  reads an index, takes at most 500 rows, and writes nothing when no row is that old.
- A mutation needs an `Origin` header equal to `PANTRY_PUBLIC_ORIGIN`. Its
  `x-pantry-csrf` header must equal the `pantry_csrf` cookie and the stored CSRF hash.
- `GET /v1/control/session` gives the identity, the support role and the memberships
  that pass a new access check. If a check has no answer, the list is `incomplete`.

### A shared kitchen screen

A tablet on the kitchen wall has a control session that is no person
(`control_session.screen_id` and `screen_name`). Each employee in the kitchen can touch it.

- **The pairing.** The tablet opens a pairing and keeps its secret
  (`POST /shared-screen/pairings`, `control/screen-pairing.ts`, the store that the menu
  screens use). An admin types the code (`kitchen_screen.pair`, FND-12). The tablet trades
  the secret one time for its session cookies
  (`POST /shared-screen/pairings/:id/session`). Both calls need the `Origin` of Pantry. A
  session of a person on that tablet ends at the same time.
- **The session** names one Organisation and the member who paired it. It ends 30 days
  after its last extension, and it has no last day. `GET /session` extends it at most one
  time in an hour. It gives the name of the screen, no email, no support role and one
  membership with the role operator.
- **What it may call** is a list of addresses (`sharedScreenMay`,
  `control/shared-screen.ts`). Each other address answers `shared_screen_refused` (403),
  also a new one. It reads the decisions, the bakes, the stock and the order queue. It
  answers a decision, moves an order, marks an item as sold out, records a bake and sends
  a short spoken command. It reads no sales, no customer, no chat, no member and no book.
- **Its role** is operator at most, also when an owner paired it. `resolveControlSession`,
  which each route for a person uses, refuses it. Only the decisions that FND-12 marks use
  the role of the member who paired it.
- **Its end.** An admin removes it (`kitchen_screen.remove`). It also ends when the member
  who paired it leaves the Organisation: the next call answers
  `control_session_revoked` (401). A member with a lower role gives the screen that role.
- An Organisation has at most 20 kitchen screens. A screen that nobody paired writes one
  pairing row, and an idle Organisation writes none.

### Organisations, members and invitations

- **Creation.** A signed-in person with a verified Google email sends
  `{ operationId, name }` and becomes the owner. The operation id is the idempotency
  key: a repeat answers with the first Organisation. A person owns at most 5 active
  Organisations (`organisation_limit_reached`). A new Organisation has the plan `beta`
  and goes to the deployed cell nearest to the person (FND-01).
- **Members.** Each member has one `service_role_grant` row and one `person` row. An
  admin changes a role below `owner` or removes a member who is not an owner. Only an
  owner gives the role `owner`, takes it away, or removes an owner. An admin who tries
  gets `organisation_owner_required` (403). A removal revokes the grant, returns the
  private chats of the member to the default Project, removes the Project
  memberships and ends the outside apps of the member (MCP-01), in one batch. Each change raises the configuration version of the
  Organisation, so a turn with the old version stops at its next authority check
  ("An answer in progress" below). The
  code and two D1 triggers keep one active owner (`organisation_final_owner_required`).
  A change with an old version answers `configuration_version_conflict`. A change to an
  `activating`, `archived`, `purging` or `purged` Organisation answers
  `organisation_lifecycle_conflict`.
- **Invitations.** An admin or an owner invites an email with the role `admin`,
  `operator` or `viewer` (`member.invite`, level 4). The operation gives no link. The
  link is a step of its own that only a person can do on the page
  (`…/invitations/:id/link`): Pantry makes a random 32-byte token, answers it one time
  and keeps only its SHA-256 hash. The page takes this step after **Invite**, and again
  with **New link** at an open invitation. Each new link ends the link before it. The
  person who invites copies the link. Pantry sends no email. While the email has an
  open invitation, a new invite with the same role answers that invitation and changes
  nothing. Another role is refused until a person revokes the open one. An invitation of
  the email that expired closes with the next invite. An invitation ends after 7 days.
  A revoke (`invitation.revoke`, level 3) keeps the person who revoked
  (`revoked_by_user_id`).
- **Accept.** The person signs in and sends the token. The verified Google email must
  equal the invitation email. A wrong token answers as a missing invitation. One batch
  writes the person, the role, the membership of the default Project and the state
  `accepted`. A second accept by the same person gives the same membership. A member
  keeps their role. An `activating` or `archived` Organisation takes no new member.

### Roles

| Role       | Rank | What it adds                                                                |
| ---------- | ---: | --------------------------------------------------------------------------- |
| `viewer`   |    1 | Reads. The access check admits only `disclose` and `replay`                 |
| `operator` |    2 | Starts work, and uses the daily pages of the shop (`roleMayOperate`)        |
| `admin`    |    3 | Configuration (`roleMayConfigure`): members, invitations, Access, approvals |
| `owner`    |    4 | The rename and the delete of the Organisation. At least one owner stays     |

A route names its lowest role, and `authorizeOrganisationControl` compares the ranks of
`CONTROL_ROLE_RANK`. Slack asks the same functions as the Portal. A person with no
membership, or with a role that is too low, gets 404. An admin gives the roles `admin`,
`operator` and `viewer`. Only an owner gives `owner` or changes an owner
(`changeOrganisationServiceRole`, `revokeOrganisationMembership`).

### Request eligibility

`OrganisationAccess` (`organisation-access/access.ts`) answers one question: may this
person or automation take this action now? Each call reads the current records. The
actions are `execute`, `disclose`, `restore` and `replay`. A control read asks for
`disclose`. A mutation asks for `execute`, unless its route names another action.

| Check                           | Rule                                                                                                             | Refusal                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Organisation                    | The placement fence of the request is current                                                                    | `authority_unavailable` |
| Organisation                    | The status is `active` or `deleted`, and the lifecycle is not `purging` or `purged`                              | `instance_ineligible`   |
| Person                          | An active `service_role_grant`. An `authenticated_session` is the live session of that person                    | `membership_ineligible` |
| Person                          | An `accepted_execution` is an accepted turn that acts for a person. It needs the active role and no live session | `membership_ineligible` |
| Person                          | A `viewer` asks only for `disclose` or `replay`                                                                  | `membership_ineligible` |
| Person                          | A `disclosure_recipient` asks only for `disclose`. An `authenticated_provider_event` asks only for `execute`     | `scope_forbidden`       |
| Workflow                        | An enabled `cue_subscription` or `schedule_binding` at the revision of the request                               | `membership_ineligible` |
| Mailbox agent, WhatsApp support | The current revision of the binding, with an active integration account                                          | `membership_ineligible` |

An archived Organisation (status `deleted`) stays eligible until its purge, so that its
owner can read and restore it. A D1 fault answers `authority_unavailable`.

### Capabilities, policy and grants

- **Catalogue.** `CAPABILITY_CATALOGUE` lists the capabilities, each at version 1. A
  capability has a label, a description, a category, a risk (`read`, `propose` or
  `external_effect`), a target kind, a provider dependency and its policy modes.
- **Policy mode.** Each Organisation has one `organisation_capability_policy` row for
  each capability: `enabled`, `approval_required` or `disabled`. The catalogue gives the
  modes that a capability accepts (`access_mode_unsupported`). Most
  accept each mode. Some accept only `enabled` or `disabled`, and a few only
  `approval_required` or `disabled`. The capability of an operation accepts each mode:
  `approval_required` raises its operations to level 3 (FND-12).
- **A change of the access.** `access.change` (level 4) takes one list of policy modes,
  new grants and revokes, so that one save needs one sign-in. The card names each
  capability and holder, and says what the holder can do after the change. The list goes
  in as one batch or not at all. A list that changes nothing writes nothing.
- **Access defaults.** `access_defaults.apply` (level 4) adds the missing rows of the baseline
  `read_and_propose` version 1: one policy row for each capability (9 `enabled`, the
  others `disabled`) and thirteen grants. The owner role and the admin role hold
  `context.case.read`, `integration.discovery.read` and `message.link.read`. The owner,
  admin and operator roles hold `cafe.shop_day.close`, because these people close the day
  on the Close the day sheet. Each role holds `portal.pages.read`, because each read keeps
  the lowest role of its page (FND-12). It changes no policy row and
  no grant that exists.
- **Policy snapshot.** `policy-snapshot.ts` compiles one versioned snapshot: the egress
  rules, the rules `allowedTools`, `deniedTools`, `approvalRequired` and `maxBudget`,
  and the output check mode (`hold` or `stream`). An `enabled` capability goes to
  `allowedTools`. An `approval_required` capability goes to `allowedTools` and to
  `approvalRequired`. A `disabled` capability goes to `deniedTools`. D1
  `policy_snapshot` is the authority, and KV holds the copy that turns read.
  `OrganisationActor.activatePolicy` refuses an older version (`policy_version_stale`)
  and a different body at the same version (`policy_version_conflict`). The run of
  each 15 minutes (`reconcileOrganisationPolicyPublication`) compares the snapshot with
  the policy rows, because a release patch writes the rows and publishes nothing. It
  publishes a new snapshot only when the rights differ. Rows that this version cannot
  read change no snapshot. If the load
  fails, `loadOrganisationPolicyOrDefaultDeny` gives a policy with no tool and no host.
- **Access grants.** An `access_grant` row gives one subject one target, and is
  `active` or `revoked`. A subject is a role, a person, a conversation, a workflow, a
  mailbox agent or a WhatsApp support binding. A target is a `platform_capability`, a
  `provider_resource`, a `file_resource`, a `commerce_read` or a `commerce_command`. A `provider_resource` grant with the scope
  `*` admits each resource of its integration account, in a capability claim and in a
  ledger proposal.
- **AI budget.** `workspace_ai_budget` limits one run: 500,000 tokens, 180 s of active
  time and 20 tool calls. An admin can raise it to 1,000,000 tokens, 600 s and 200
  calls (`ai_budget.set`, level 3). A change publishes a new policy snapshot.
- **Prompt in place.** A Portal action outside the grants of a person answers 403
  `…_permission_required`, with the capability and the `person` grant that it needs.

### Agent authority

- Each turn carries one `RequestAuthority`: `direct_conversation`,
  `shared_conversation`, `workflow` (also cues and schedules), `agent_mailbox`,
  `whatsapp_support` or `control`.
- `validateLiveRequestAuthority` asks the access check and reads the live records. For
  a person, the grant must have the same role and the same configuration version.
- `compileTurnAuthority` selects the active grants that apply to the authority
  (`selectActiveGrants`). A direct conversation and a Portal chat use the grants of the
  role and of the person. A shared conversation uses the grants of the role and of the
  conversation. An automation uses the grants of its own binding.
- The result is an `AuthorityPartition`: its key, the digest of the selected grants,
  the capability keys and the policy version, under one SHA-256 digest.
- `authorizeCapabilityUse` checks each capability claim again. It fails with
  `capability_not_granted`, `selected_grants_superseded` or
  `organisation_policy_superseded`. A policy activation notifies no Session
  (`consumers: 0`). The next message compiles the authority at the current policy
  version. A role change and a removal signal the open chat pages (`signalChat`), and
  each page reads again.
- **An answer in progress.** The turn of a person holds the configuration version of
  its start, and each check of the turn compares it with the current version. A change
  of a member, of a grant, of a policy mode, of the AI budget or of the AI source raises
  the version. So an Access change, such as an Allow in one chat, ends each turn of a
  person that runs then: no turn goes on with the rights of an earlier version. A Portal
  chat reads the rights of the person again when a step ends (`runConversation` in
  `chat/turn/run.ts`):
  - The person may not run the chat now, because the role, the membership or the
    sign-in is gone. The request ends with "Your access changed while the AI was
    working. Sign in with workspace admin access, then retry." The chat gets no answer.
  - The person may run the chat, and the version or the role of the step is not the
    current one. The step starts again one time, as the next step of the request. The
    new step gets its authority from the current membership, role, policy and grants,
    so a right that the change took away is not used. The chat shows the note "The
    settings of this workspace changed while the AI was working. The response started
    again with the current settings." Nothing of the earlier step is delivered.
  - A second change in the same request, or a change in the last step of a request, ends
    the request with "The settings of this workspace changed while the AI was working.
    Retry to get the response."
  - A step that ended for a budget limit, the Kiji AI balance or a card that waits keeps
    the text of that cause.

  The model work of the earlier step is paid again. An Organisation with no chat in
  progress does nothing more: the check is part of a step that runs. The restart is a
  rule of the Portal chat. A Slack request that waits continues with the authority of
  the same person at the current version (`refreshSlackRequestAuthority`), and a
  person who left gets no turn.

- **Permission request.** With the tool `request_permission`, an agent asks an owner or
  an admin for access. It can name the 48 capabilities of `PERMISSION_REQUESTABLE` and
  the 11 record reads of `REQUESTABLE_ENTITY_TYPE_READS`. The list has no supplier payout
  capability and no order cancellation capability. Six
  of the reads are refused in a shared channel. Allow succeeds only when the access is
  there: the Portal first enables the capabilities and adds the grants
  (`permission_missing`). An owner or an admin reads each request that waits. Another
  member reads only their own requests.

### Action classes

The catalogue gives each capability one risk. The code has no other list of action
classes.

| Risk              | Capabilities | Policy modes that the catalogue accepts                                                            |
| ----------------- | -----------: | -------------------------------------------------------------------------------------------------- |
| `read`            |           27 | `enabled` or `disabled`                                                                            |
| `propose`         |           16 | 15 accept `enabled` or `disabled`. 1 accepts each mode                                             |
| `external_effect` |           40 | 22 accept `enabled` or `disabled`. 7 accept `approval_required` or `disabled`. 11 accept each mode |

The action ledger holds only commerce actions. With the mode `enabled`, an
`external_effect` capability such as `whatsapp.support.reply.send` runs with no ledger
entry.

### The action ledger

`OrganisationActor` keeps the ledger in its SQLite storage. An entry is a commerce
action (host `pantry.commerce`). It binds the Case, the Session, the proposal, the `RequestAuthority`, the `AuthorityPartition`, the flow
binding, the `ActionAuthority`, the resource key and the idempotency key.

```text
proposed -> approval_requested -> signed -> executing
  -> confirmed | failed | indeterminate          (also: rejected, expired)
```

- A proposal needs a partition that holds the capability key of the action, and a flow
  binding of the same Organisation, Session and partition. The same proposal id gives
  the same entry. A different body fails with `action_replay`.
- An entry in `proposed`, `approval_requested` or `signed` becomes `expired` at its
  expiry, when a call next uses the ledger. A read of the ledger is such a call. Each
  proposer sets 15 minutes. The supplier payout proposer sets the earlier of 15 minutes
  and the execution deadline of the payout plan.
- Execution starts only from `signed`, under a lease of 5 minutes. The Actor alarm, or
  the next ledger call, moves an entry with an ended lease to `indeterminate`.
- A second action on the same account and resource key waits while another entry is
  `executing` or `indeterminate`, or was `signed` before it (`resource_busy`). Approvals
  of one resource run in the order of their signs, so two `signed` entries never block
  each other.
- The same receipt settles an entry again with no change. A different receipt fails
  with `action_receipt_conflict`.
- A retry from `indeterminate` needs evidence: `provider_idempotency_absent`,
  `provider_idempotent_replay` or `local_effect_absent`.
- An ended entry stays in the ledger. It is the approval evidence of its action.

### Approval and the strong sign-in

`ApprovalEvidence` (`approval-authentication.ts`) keeps the principal apart from the
ceremony. The principal is an `app_user` with the role `owner` or `admin`. Each ceremony
binds the Organisation, the action nonce, the action digest, the policy binding
`unversioned_default`, an issue time and an expiry. The digest covers each field of the
action, also its amount, its expiry and its resource key. A changed action needs a new
decision.

Two kinds of step need a strong sign-in: an approval in the action ledger, and an
operation of level 4 (FND-12). Both call `proveStrongSignIn`
(`foundation/control/worker/strong-sign-in.ts`). The person has two ways:

| Way     | What the person does                                               | Evidence              |
| ------- | ------------------------------------------------------------------ | --------------------- |
| Passkey | One tap: the face, the finger or the code of the phone or computer | `webauthn_step_up`    |
| Google  | A new sign-in at Google in a window                                | `google_oidc_step_up` |

1. The Portal calls `POST …/strong-sign-in` with the id of the action or of the card. The
   member must be able to decide it, and it must wait. Pantry stores the binding in
   `passkey_ceremony`, one for each person. The challenge is the SHA-256 of the binding.
   It ends after 10 minutes, or earlier with the action. With no passkey, the answer is
   `passkey: null`.
2. **Passkey.** The browser signs the challenge. Pantry checks the web address, the
   relying party (the host of `PANTRY_PUBLIC_ORIGIN`), the check of the person
   (`user verified`), the signature and the use counter. The challenge works one time.
   The check uses WebCrypto and the keys ES256 and RS256.
3. **Google.** The Portal opens `GET /v1/control/auth/google/start?purpose=approval` in a
   window. Google must show its sign-in (`prompt=login`, `max_age=0`). The callback makes
   a new control session and the cookie `pantry_approval`, signed with HMAC-SHA-256. The
   grant works one time, and the session must be 10 minutes old or less.
4. `POST …/approval` or `…/operation-decisions/:id/allow` carries the passkey answer, or
   the browser sends the cookie. The proof must be for this person, Organisation, action
   and digest. Then the ledger entry is `signed`, or the operation runs.
5. For a ledger action, the Portal calls `POST …/execute`.

**The passkeys of a person.** `user_passkey` in the global D1 holds up to 10 for each
person: the public key, a name, the use counter and the last use. They belong to the
person, not to an Organisation. A person adds one in the 10 minutes after a new Google
sign-in (`purpose=passkey` or `purpose=approval`), from the offer after a Google
confirmation or from **Passkeys** in the account menu. The same dialog removes one.
Pantry asks for no attestation and never sees the private key. No agent can add, use or
remove a passkey.

- **Reject.** An owner or an admin sends `{ "reason": "merchant_declined" }`. A
  rejection needs no strong sign-in, because it changes nothing outside Pantry.
- **Supplier payout.** The approver cannot be the person who proposed the destination
  (`supplier_payout_approver_forbidden`). A changed payout answers
  `supplier_payout_approval_stale`.
- **Slack.** A button decides only for an owner or an admin whose Slack user has a
  verified link. The ceremony `slack_verified_link` lasts 60 s. Approve and Decline
  work only for the five kinds of `SLACK_APPROVABLE_ACTION_KINDS`: a catalogue listing,
  a product description, tracking, an offer price and a menu price.
  Approve signs the action and runs it in the same click, with no `/execute` call. The
  same person can Deny a permission request on its Slack card.
- Each approval needs the session or the verified Slack link of a person. An agent
  has neither.

### The decisions that wait for a person

| Kind                 | Store                                                                                                     | Who decides                                                 | Life                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------- |
| `governed_action`    | `action_ledger` in `OrganisationActor` SQLite                                                             | Owner or admin                                              | 15 minutes, or less for a supplier payout |
| `held_output`        | `held_output_request` in regional D1 (FND-07)                                                             | A member who may see the content, by the reason of the hold | 7 days                                    |
| `permission_request` | `agent_permission_request` in regional D1                                                                 | Owner or admin                                              | 7 days                                    |
| `email_review`       | The Case. Its projections are `email_reply_proposal` and `email_operational_proposal_projection` (INB-01) | Owner or admin                                              | 72 hours                                  |
| `operation`          | `operation_decision` in regional D1 (FND-12)                                                              | The person who asked, or each person with the role          | 1 hour, or 24 hours for a role            |

- **Held output.** The decider must see the content and pass the access check for
  `execute`, so a viewer cannot decide. For the reason `private_source`, that member
  decides. For `outside_written`, only the person who asked decides. For each other
  reason, an owner, an admin or the person who asked decides.
- **Email review.** A Gmail reply is in `email_reply_proposal`. An operational email
  (`operational_new_message`) is in `email_operational_proposal_projection`.
- **The one read.** `GET …/decisions` gives the reader a `PendingDecisionList`, newest
  first. `listPendingDecisions` reads each store one time and copies no record. The
  ledger read first ends the entries that are due, as each ledger call does. The other
  four reads write nothing. Each store applies the check of its own page. A Case approval wait is the same
  decision as its ledger entry, so it gives no second item. If the ledger does not
  answer, the read answers 503 `pending_decisions_unavailable`.
- **The one decide call.** `decidePendingDecision` takes a `PendingDecisionCall`: the
  kind, the id of the entry and the answer `allow` or `refuse`. The decide routes call
  it. The request is the proof of the person. Each store keeps its role check, its
  step-up grant, its mutation boundary, its receipt and its effect.
- **One look.** The Portal shows a decision with `DecisionButtons` or with
  `PermissionRequestDialog`. In Slack, `decisionCardBlocks` builds each card.

## Contracts

- **Global D1** (`workers/platform/migrations-global/0001_current_schema.sql`):
  `app_user`, `control_session`, `control_oidc_state` and `control_support_role`.
  `control_mutation_receipt` is in both baselines.
- **Regional D1** (`workers/platform/migrations-regional/0001_current_schema.sql`):
  `person`, `service_role_grant`, `organisation_invitation`, `access_grant`,
  `organisation_capability_policy`, `policy_snapshot`, `workspace_ai_budget`,
  `agent_permission_request`, `person_authz_role` and `person_authz_audit`.
- **Actor SQLite:** `action_ledger` (`actors/action-ledger.ts`) and
  `organisation_policy_head` in `OrganisationActor`.
- **Contracts:** `RequestAuthority`, `OrganisationAdmissionAction`,
  `OrganisationUserAuthority`, `CapabilityDefinition` and the grant types in
  `packages/contracts/src/` (`types/RequestAuthority.ts`, `organisation-access.ts`,
  `access-control.ts`). `PendingDecision` and `readOrganisationCreationRequest` are in
  `packages/control-api/src/` (`pending-decisions.ts`, `organisations.ts`).
- **Capabilities:** `foundation/authority/authorization/capability-catalogue.ts`. A
  new capability needs `node scripts/capability-policy-backfill-sql.mjs`, which adds a
  `disabled` row for each Organisation that lacks one.
- **Agent tool:** `request_permission` (`agent-tools/catalog/permission.ts`). A Slack
  thread turn and a Portal chat turn get it, with the capabilities that the turn lacks.
- **Receipts and audit.** A mutation with a receipt carries an `Idempotency-Key`
  header, and a member change also `x-pantry-configuration-version`.
  `control_mutation_receipt` keeps the answer for a replay. A role change and a removal
  write an `onboarding_audit_event`. An invitation issue, link, revoke and accept take only
  the `Idempotency-Key`, and each writes its receipt and one `onboarding_audit_event`
  (`target_kind` `invitation`) in the batch of its change. The receipt of a
  new link keeps no token, so a replay answers without the link. A
  replay of an accept answers the person's membership as it is now.

The control routes are under `/v1/control`. `…` is `/v1/control/organisations/:id`.

| Route                                                                                      | Role                                  | Purpose                                             |
| ------------------------------------------------------------------------------------------ | ------------------------------------- | --------------------------------------------------- |
| `GET /auth/google/start`, `GET /auth/google/callback`                                      | None. Operator for `purpose=approval` | Sign-in and a new sign-in                           |
| `GET`, `POST /passkeys`, `DELETE /passkeys/:id`                                            | A session                             | The passkeys of the person                          |
| `POST …/strong-sign-in`                                                                    | Operator, and who decides             | Ask for the passkey of one step                     |
| `GET /session`, `POST /session/rotate`, `POST /logout`                                     | A session                             | Read, rotate and end the session                    |
| `POST /shared-screen/pairings`, `POST /shared-screen/pairings/:id/session`                 | None; the secret of the pairing       | Open a pairing, collect the session of a screen     |
| `GET`, `POST /organisations`                                                               | A session                             | The memberships of the person; make an Organisation |
| `GET …/members`                                                                            | Viewer                                | The members                                         |
| `GET …/invitations`                                                                        | Viewer                                | List the open invitations                           |
| `POST …/invitations/:id/link`                                                              | Admin                                 | Make a new link of an open invitation               |
| `POST …/invitations/:id/accept`                                                            | A session, no role                    | Accept with the token                               |
| `GET …/access-control`, `GET …/access-control/options`, `POST …/access-control/explain`    | Viewer                                | The Access page and the reason of a decision        |
| `POST …/access-control/grants`, `…/capabilities/:id`                                       | Admin                                 | One grant or one mode, for the mailbox setup        |
| `GET …/access-control/ai-budget`                                                           | Viewer                                | Read the AI budget                                  |
| `GET …/access-control/permission-requests`, `GET …/access-control/permission-requests/:id` | Viewer                                | Permission requests and held outputs                |
| `POST …/access-control/permission-requests/:id/decision`                                   | Admin                                 | Allow or deny a permission request                  |
| `GET …/decisions`                                                                          | Viewer                                | The one read of the decisions                       |
| `POST …/operation-decisions/:id/allow`, `/refuse`                                          | Operator, and who decides (FND-12)    | Answer an operation that waits                      |
| `POST …/commerce/actions/:nonce/approval`, `/rejection`, `/execute`                        | Admin                                 | Decide and run a commerce action                    |
| `GET`, `POST /v1/admin/person-roles`                                                       | The bearer `ORGANISATION_ADMIN_TOKEN` | Give or remove the `approve` role of a person       |

The main files, under `workers/platform/src/`:

| Topic                        | Files                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in, sessions            | `control/oidc.ts`, `control/routes/sessions.ts`, `control/authorization.ts`, `data/control-plane.ts`                                                                                                                                                                                                                                                                                |
| Accounts                     | `organisation-access/access.ts`, `organisation-access/creation.ts`, `organisation-access/invitations.ts`, `control/routes/onboarding.ts`                                                                                                                                                                                                                                            |
| Capabilities, grants, policy | `authorization/capability-catalogue.ts`, `authorization/requestable-capabilities.ts`, `authorization/access-grants/compiler.ts`, `authorization/access-grants/turn-authority.ts`, `request-authority/index.ts`, `policy-snapshot.ts`, `actors/organisation/organisation-policy.ts`, `data/capability-policy.ts`, `access-control/access-requests.ts`, `data/workspace-ai-budget.ts` |
| Ledger, approval             | `actors/action-ledger.ts`, `approval-authentication.ts`, `control/routes/commerce/actions.ts`, `slack/commerce-approval.ts`                                                                                                                                                                                                                                                         |
| Decisions                    | `control/pending-decisions.ts`, `control/decide-pending-decision.ts`, `control/pending-decision-parts.ts`, `control/routes/pending-decisions.ts`, `control/routes/agent-permission-requests.ts`, `control/routes/held-output-requests.ts`, `slack/decision-card.ts`, `slack/permission-request-deny.ts`                                                                             |

The Portal files are `areas/organisation/ui/features/access/` (the Access page and the
prompts), `features/integrations/workspace.tsx` (members and invitations),
`pages/account-invitation.tsx` and `ui/decision-buttons.tsx`.

`scripts/layers.json` gives the module of each file:

| Module                    | Files                                                                                                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `foundation/tenancy`      | `organisation-access/`, `data/control-plane.ts`, `data/workspace-ai-budget.ts`                                                                                                           |
| `foundation/authority`    | `authorization/`, `access-control/`, `request-authority/`, `policy-snapshot.ts`, `data/capability-policy.ts`, `actors/action-ledger.ts`, `approval-authentication.ts`                    |
| `foundation/control`      | `control/oidc.ts`, `control/routes/sessions.ts`, `control/authorization.ts`, `control/pending-decisions.ts`, `control/decide-pending-decision.ts`, `control/routes/pending-decisions.ts` |
| `foundation/agent`        | `actors/organisation/organisation-policy.ts`                                                                                                                                             |
| `foundation/conversation` | `control/routes/agent-permission-requests.ts`, `control/routes/held-output-requests.ts`                                                                                                  |
| `areas/organisation`      | `control/routes/onboarding.ts`                                                                                                                                                           |
| `areas/commerce`          | `control/routes/commerce/actions.ts`                                                                                                                                                     |
| `surfaces/slack`          | `slack/commerce-approval.ts`, `slack/decision-card.ts`, `slack/permission-request-deny.ts`                                                                                               |
| `workers/platform`        | `control/pending-decision-parts.ts`                                                                                                                                                      |

## Rules and limits

| Action                                                       | Viewer                                             | Operator                  | Admin                                            | Owner                                            | Agent                           |
| ------------------------------------------------------------ | -------------------------------------------------- | ------------------------- | ------------------------------------------------ | ------------------------------------------------ | ------------------------------- |
| Read members, invitations, Access and the AI budget          | Yes                                                | Yes                       | Yes                                              | Yes                                              | Yes, as the person              |
| Pass the access check for `execute`                          | No                                                 | Yes                       | Yes                                              | Yes                                              | Under the authority of its turn |
| Invite, revoke an invitation, change a role, remove a member | No                                                 | No                        | Yes                                              | Yes                                              | Asks. A person confirms         |
| Change a grant, a policy mode or the AI budget               | No                                                 | No                        | Yes                                              | Yes                                              | Asks. A person confirms         |
| Allow or deny a permission request                           | No                                                 | No                        | Yes                                              | Yes                                              | No                              |
| Approve a governed action                                    | No                                                 | No                        | With a step-up, or on a Slack card for six kinds | With a step-up, or on a Slack card for six kinds | No. It proposes                 |
| Decide a held output                                         | No                                                 | By the reason of the hold | By the reason of the hold                        | By the reason of the hold                        | No                              |
| Reject a governed action                                     | No                                                 | No                        | Yes                                              | Yes                                              | No                              |
| Rename or delete the Organisation                            | No                                                 | No                        | No                                               | Yes                                              | Asks with a card                |
| Make an Organisation                                         | Each signed-in person with a verified Google email |                           |                                                  |                                                  | No                              |

| Limit                                                                      | Value                                                                               | Constant                                                                                  |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Session: from its last extension, from its sign-in, renewal step           | 7 days, 30 days, 1 hour                                                             | `CONTROL_SESSION_TTL_MS`, `CONTROL_SESSION_MAX_AGE_MS`, `CONTROL_SESSION_RENEWAL_STEP_MS` |
| Session of a kitchen screen: from its last extension; its pairing          | 30 days; 10 minutes                                                                 | `SHARED_SCREEN_SESSION_TTL_MS`, `PAIRING_MS`                                              |
| OIDC state; clock difference of an ID token                                | 10 minutes; 60 s                                                                    | `OIDC_STATE_TTL_MS`, `CLOCK_SKEW_SECONDS`                                                 |
| Row kept after its end: session, OIDC state                                | 30 days, 1 day                                                                      | `ENDED_SESSION_RETENTION_MS`, `ENDED_OIDC_STATE_RETENTION_MS`                             |
| Step-up sign-in and its challenge; Slack approval                          | 10 minutes; 60 s                                                                    | `APPROVAL_STEP_UP_MAX_AGE_MS`, `SLACK_APPROVAL_WINDOW_MS`                                 |
| Action expiry                                                              | 15 minutes. A supplier payout: the earlier of 15 minutes and its execution deadline | `ACTION_PROPOSAL_EXPIRY_MS`; the payout proposer adds `Math.min`                          |
| Execution lease                                                            | 5 minutes                                                                           | `ACTION_EXECUTION_LEASE_DURATION_MS`                                                      |
| Invitation                                                                 | 7 days                                                                              | `INVITATION_TTL_MS`                                                                       |
| Active Organisations of one owner; name length at creation and at a rename | 5; 2 to 120 characters                                                              | `ORGANISATION_OWNER_LIMIT`, `ORGANISATION_NAME_MIN`, `ORGANISATION_NAME_MAX`              |
| Answer that one read can use again                                         | 5 s                                                                                 | `READ_ANSWER_MS`                                                                          |
| Permission request; held output                                            | 7 days; 7 days                                                                      | `AGENT_PERMISSION_REQUEST_LIFETIME_MS`, `HELD_OUTPUT_REQUEST_LIFETIME_MS`                 |
| Mutation receipt                                                           | 24 hours                                                                            | `MUTATION_RECEIPT_TTL_MS`                                                                 |
| AI budget, highest values                                                  | 1,000,000 tokens, 600 s, 200 calls                                                  | `WORKSPACE_AI_BUDGET_MAXIMUM`                                                             |
| Entries that the one read looks at                                         | 50 ledger entries, 100 email proposals                                              | `ACTION_READ_LIMIT`, `EMAIL_REVIEW_READ_LIMIT`                                            |

- **Three legs.** An operation needs a principal that permits it, and a policy and
  grants that permit the capability. It also needs a state that permits this exact
  transition. If one leg fails, Pantry denies the operation.
- **No authority from input.** A display name, a provider alias, a browser value, a
  prompt or a tool name gives no authority. The tool identity comes from the accepted
  catalogue. An approval binds one action digest and cannot approve a later change.
- **Accounts are for people.** An agent changes nobody's rights alone. An invitation, a
  role, a removal, a grant and a policy mode are level 4 operations: the agent can ask,
  and the person who asked confirms with a sign-in. Only a person makes the link of an
  invitation, or accepts one (`control/routes/onboarding.ts`).
- **Audit records.** `onboarding_audit_event` and `person_authz_audit` have columns for
  identities, operations, versions and reason codes, and no column for a credential.
  `control_mutation_receipt` keeps the answer body of a mutation. A route that answers
  with a secret gives the receipt a body without it. No general check enforces this.
  Platform
  code logs through `traceLog` and `traceWarn`.
- **Information flow.** The ledger stores the flow binding of each action. A permission
  request stores capability ids and record types, with no record content. FND-07 owns
  the labels, the exit check, the `approval_required` check and the held outputs.
- **End of an Organisation.** The purge erases the roles, the invitations, the grants,
  the policy rows, the snapshots and the permission requests
  (`foundation/authority/data/purge-entries.ts`).
- **Out of scope:** passwords and other sign-in providers; an email for an invitation;
  roles for one location; prepaid credit.

The boundaries:

- FND-01 owns the placement, the execution scope and `control_mutation_receipt`. FND-02
  owns the Actor runtime. FND-03 owns the Case approval wait and the Case outbox.
- FND-04 owns the model routes and the run budget of a Session. FND-07 owns information
  flow and held outputs. FND-08 owns Kiji Vault, the credential resolvers and
  revocation. FND-09 owns the tool catalogue and its effects.
- ORG-01 owns the setup, the activation, the archive, the restore and the purge of an
  Organisation, and the support roles. ORG-02 owns Jev from Kiji and its paid use.
- The commerce specs (COM-01, COM-05) own the commerce actions of the ledger. INB-01
  owns the email proposals.
- [Plan 95](../../plan-95-pantry-own-accounts.md) stays a plan for its step 6.

## Open work

- **Billing (Plan 95 step 6).** Plans, credits, paid Jev use and the capabilities
  `billing.account.read` and `billing.account.manage` are built (BIL-01). Billing stays
  closed on every deployment until the Kiji Stripe account exists.
- **Other ceremonies.** `webauthn_step_up` parses, but no route makes it. Refactor 19
  removed the Seams wallet branch `seams_nep413`. `/v1/admin/person-roles` writes the `approve` role, and no approval reads it.
  The policy binding of an approval is always `unversioned_default`.
- **The one read and the one decide call.** Today calls `GET …/decisions` for the
  operations that wait. Each other page reads the list of its own store. An agent reads
  the decisions with `needs_me_read` (FND-12), in a Portal chat and in Slack. Each store
  takes a `MemberReader`: a live member, from a request or from a turn. The Slack buttons of a
  commerce action and the Deny of a permission request call their stores directly. Each
  store answers with a `Response`, not a `Result`.
- **Other decisions** are not in the one read. Examples are configuration drafts, side
  Case proposals, memory candidates, Slack message drafts and WhatsApp replies. Each
  keeps its own store, route and card.
- **Cell of a new Organisation.** A person cannot select the cell of a new
  Organisation. Pantry takes the deployed cell nearest to the person (FND-01).

## Sources

- [Security architecture](../../architecture/security.md), the sections "Identity,
  approval and authorization" and "Policy snapshot and session pinning". It gives no
  evidence link.
- Background: [Plan 95](../../plan-95-pantry-own-accounts.md) (Pantry's own accounts)
  and [Refactor 17](../../refactor-17.md), the entries "A2.1 — One decision API" and
  "A2.1: the decisions", and Appendix E. They give no archive link for this subsystem.
- Where a source differs from the code, this spec follows the code. E2E journeys in
  `workers/platform/tests/e2e/`. Accounts:
  `organisation-setup.test.ts`, `sign-in-retention.test.ts`,
  `organisation-invitation.test.ts`, `access-operations.test.ts`,
  `member-removal-access.test.ts`, `organisation-archive-access.test.ts`,
  `slack-viewer-refusal.test.ts` and `bakery-agent-canvas.test.ts`. Grants and policy:
  `grant-placement.test.ts`, `grant-writers-placement.test.ts`,
  `policy-publication-placement.test.ts`, `commerce-propose-permission.test.ts`,
  `commerce-write-permission.test.ts`, `slack-follow-up-authority.test.ts` and
  `chat-access-change-during-answer.test.ts`.
  Permission requests: `slack-permission-request.test.ts`,
  `chat-permission-request.test.ts`, `chat-agent-permission-request.test.ts` and
  `slack-proposal-permission.test.ts`. Approval and decisions:
  `slack-commerce-approval.test.ts`, `pi-commerce-actions.test.ts`,
  `portal-chat-approval-wait.test.ts`, `slack-offer-price-change.test.ts`,
  `mail-reply-shared-draft.test.ts`, `slack-held-output.test.ts` and
  `slack-held-effect.test.ts`.
- Browser journeys: `scripts/frontend-foundation/portal-account-setup-journey.mjs` and
  `scripts/frontend-foundation/portal-journey.js`.
