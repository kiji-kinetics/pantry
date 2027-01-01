import {
  changedSteps,
  planAccessChanges,
  planAccessDefaults,
  settleAccessChanges,
  settleAccessDefaults,
  type AccessChange,
  type AccessPlan,
} from "@kiji-kinetics/authority/access-control/access-changes";
import type {
  AccessGrantTarget,
  GrantSubject,
} from "@kiji-kinetics/authority/authorization/access-grants/types";
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
  capabilityDefinitionById,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  createAccessGrant,
  revokeAccessGrant,
} from "@kiji-kinetics/authority/data/access-grants";
import {
  prepareSlackConversationBaselineGrants,
  writeOrganisationCapabilityPolicy,
} from "@kiji-kinetics/authority/data/capability-policy";
import {
  configurePersonRole,
  listOrganisationPersonRoles,
} from "@kiji-kinetics/authority/data/person-authz";
import {
  compilePublishAndActivateOrganisationPolicy,
  reconcileOrganisationPolicyPublication,
} from "@kiji-kinetics/authority/policy-snapshot";
import type { SeededRandom, WorkerCall } from "@kiji-kinetics/std/simulation";
import {
  changeOrganisationServiceRole,
  revokeOrganisationMembership,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { ControlMutation } from "@kiji-kinetics/tenancy/data/control-mutation";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

import { ask, oneOrTwo, pause } from "../callers";
import { HOUR, MINUTE, insertRow } from "../support";
import {
  answer,
  hold,
  scopeFor,
  watch,
  type Watch,
  type Worker,
} from "./ledger";
import type { Grant, ShopRows } from "./model";
import {
  CONTROLLED_CAPABILITIES,
  CONVERSATIONS,
  FILES,
  LABELS,
  PEOPLE,
  ROLES,
  WORKFLOWS,
  channelOf,
  moveObject,
  onlyPersonOf,
  placementRow,
  policyParts,
  type Shop,
} from "./world";

const MODES = ["enabled", "disabled", "approval_required"] as const;
const CHANNEL_CAPABILITIES = [
  CAPABILITY_KEYS.contextCaseRead,
  CAPABILITY_KEYS.messageAttachmentInspect,
  CAPABILITY_KEYS.messageLinkRead,
] as const;
const PUBLICATION_WAITS_MS = [0, 100, 400];
const ACTIVATION_ANSWERS_MS = [0, 0, 200, 2_000];
const OVERTAKEN_WAITS_MS = [0, 250, 1_000];

export async function administer(worker: Worker): Promise<void> {
  const { random } = worker;
  for (let round = random.between(3, 8); round > 0; round -= 1) {
    await pause(worker, 12 * HOUR);
    const changes = accessChanges(worker);
    if (random.chance(0.4))
      await Promise.all([
        changeAccess(worker, changes),
        changeAccess(worker, accessChanges(worker)),
      ]);
    else await oneOrTwo(worker, () => changeAccess(worker, changes));
  }
}

function accessChanges(worker: Worker): readonly AccessChange[] {
  const changes = Array.from({ length: worker.random.between(1, 3) }, () =>
    accessChange(worker),
  );
  return changes.filter(
    (change, index) =>
      change.kind !== "mode" ||
      changes.findIndex(
        (other) =>
          other.kind === "mode" && other.capabilityId === change.capabilityId,
      ) === index,
  );
}

function accessChange(worker: Worker): AccessChange {
  const { random, ledger, shop, world } = worker;
  const kind = random.pick(["mode", "grant", "grant", "revoke"] as const);
  switch (kind) {
    case "mode":
      return {
        kind,
        capabilityId: anyCapability(random),
        mode: random.pick(MODES),
      };
    case "grant": {
      const target = grantTarget(shop, random);
      return { kind, subject: grantSubject(worker), target };
    }
    case "revoke": {
      const owner = random.chance(0.9) ? shop : random.pick(world.shops);
      const { grants } = ledger.now(owner);
      return {
        kind,
        grantId: (random.chance(0.8)
          ? activeGrant(random, grants)
          : random.pick(grants)
        ).grantId,
      };
    }
  }
}

const anyCapability = (random: SeededRandom) =>
  random.pick(
    random.chance(0.4)
      ? CONTROLLED_CAPABILITIES.slice(0, 2)
      : CONTROLLED_CAPABILITIES,
  );

function activeGrant(random: SeededRandom, grants: readonly Grant[]): Grant {
  const active = grants.filter(({ isActive }) => isActive);
  return random.pick(random.chance(0.6) ? active.slice(-4) : active);
}

function grantTarget(shop: Shop, random: SeededRandom): AccessGrantTarget {
  const capabilityId = anyCapability(random);
  switch (capabilityId) {
    case CAPABILITY_KEYS.emailMailboxRead:
      return {
        kind: "provider_resource",
        capabilityId,
        capabilityVersion: 1,
        integrationAccountId: shop.accounts.gmail,
        resourceScope: random.pick(LABELS),
      };
    case CAPABILITY_KEYS.fileRead: {
      const providerFileId = random.pick(FILES);
      return {
        kind: "file_resource",
        capabilityId,
        capabilityVersion: 1,
        integrationAccountId: shop.accounts.google_drive,
        scope: { kind: "gdrive_file", providerFileId, name: providerFileId },
      };
    }
    default:
      return {
        kind: "platform_capability",
        capabilityId,
        capabilityVersion: 1,
      };
  }
}

function grantSubject({ random, shop, ledger }: Worker): GrantSubject {
  const kind = random.pick([
    "organisation_role",
    "person",
    "person",
    "conversation",
    "workflow",
  ] as const);
  switch (kind) {
    case "organisation_role":
      return { kind, role: random.pick(ROLES) };
    case "person":
      return { kind, personId: random.pick(PEOPLE).personId };
    case "conversation":
      return {
        kind,
        integrationAccountId: shop.accounts.slack,
        conversationId: random.pick(CONVERSATIONS),
      };
    case "workflow": {
      const workflowId = random.pick(WORKFLOWS);
      return {
        kind,
        workflowKind: "cue_subscription",
        workflowId,
        workflowRevision:
          ledger.now(shop).workflows.get(workflowId)?.version ?? 1,
      };
    }
  }
}

function mutationOf<Boundary extends ControlMutation["boundary"]>(
  { world, shop, random }: Worker,
  operation: string,
  boundary: Boundary,
  fenceToken = "no_fence",
) {
  const id = `${world.simulation.nextId(shop.name)}_${fenceToken}`;
  return {
    boundary,
    scope: {
      userId: random.pick(PEOPLE).userId,
      organisationScope: shop.organisationId,
      route: "/operations",
      operation,
    },
    identity: {
      receiptId: `receipt_${id}`,
      auditEventId: `audit_${id}`,
      correlationId: `correlation_${id}`,
      causationId: `causation_${id}`,
      portalSubjectHash: "a".repeat(64),
      createdAt: world.simulation.nowMs(),
    },
  };
}

const unversioned = (key: string) =>
  ({
    kind: "unversioned",
    idempotencyKey: key,
    requestHash: "b".repeat(64),
  }) as const;

async function changeAccess(
  worker: Worker,
  changes: readonly AccessChange[],
): Promise<void> {
  for (const waitMs of OVERTAKEN_WAITS_MS) {
    await worker.world.simulation.sleep(waitMs, "change again");
    if ((await tryChange(worker, changes)) !== false) return;
  }
}

function tryChange(
  worker: Worker,
  changes: readonly AccessChange[],
): Promise<boolean | undefined> {
  const { world, shop, ledger } = worker;
  return ask(worker, `change ${JSON.stringify(changes)}`, async (db, call) => {
    const scope = await scopeFor(worker, db);
    if (scope === null) return false;
    const planning = watch(worker);
    const plan = answer(
      worker,
      "plan the changes",
      await planAccessChanges({ scope, changes }),
      {
        access_mode_unsupported: () =>
          changes.some(
            (change) =>
              change.kind === "mode" &&
              change.mode === "approval_required" &&
              capabilityDefinitionById(change.capabilityId).policyModes ===
                "enabled_disabled",
          ),
        access_grant_not_found: () =>
          changes.some(
            (change) =>
              change.kind === "revoke" &&
              planning.ever(
                ({ grants }) =>
                  !grants.some(({ grantId }) => grantId === change.grantId),
              ),
          ),
        access_read_failed: planning.isDisturbed,
      },
    );
    if (plan === undefined) return false;
    hold(
      plan.grants.every(
        ({ held }) =>
          held === null ||
          planning.ever(({ grants }) =>
            grants.some(
              ({ grantId, isActive }) => isActive && grantId === held.grantId,
            ),
          ),
      ),
      "true_answer",
      () => "a grant that is not active counts as held",
    );
    const steps = changedSteps(plan);
    if (Object.values(steps).every(({ length }) => length === 0)) return true;
    const mutation = mutationOf(
      worker,
      "access.change",
      unversioned(world.simulation.nextId(`${worker.name} key`)),
      scope.fenceToken,
    );
    const settling = watch(worker);
    const created = answer(
      worker,
      "settle the changes",
      await settleAccessChanges({ scope, plan, mutation }),
      settlementRefusals(
        settling,
        plan,
        scope,
        ({ rules, grants }) =>
          steps.modes.some(
            ({ capabilityId, policy }) =>
              rules.get(capabilityId)?.revision !== policy.revision,
          ) ||
          steps.revocations.some(({ grantId }) =>
            grants.some(
              (grant) => grant.grantId === grantId && !grant.isActive,
            ),
          ),
      ),
    );
    const { receiptId } = mutation.identity;
    const now = ledger.now(shop);
    if (created === undefined) {
      hold(
        settling.isDisturbed() || !isMarked(now, receiptId),
        "true_answer",
        () => `a refused change left ${receiptId}`,
      );
      return false;
    }
    const isOurs = (grantId: string, isActive: boolean) =>
      now.grants.some(
        (grant) =>
          grant.grantId === grantId &&
          grant.isActive === isActive &&
          grant.receipt === receiptId,
      );
    hold(
      steps.modes.every(({ capabilityId, mode, policy }) => {
        const rule = now.rules.get(capabilityId);
        return (
          rule?.receipt === receiptId &&
          rule.mode === mode &&
          rule.revision > policy.revision
        );
      }) &&
        created.length === steps.grants.length &&
        created.every(({ grantId }) => isOurs(grantId, true)) &&
        steps.revocations.every(({ grantId }) => isOurs(grantId, false)),
      "true_answer",
      () => ({ receiptId, steps }),
    );
    ledger.count("access changed");
    return publish(worker, call);
  });
}

const isMarked = ({ grants, rules }: ShopRows, receiptId: string) =>
  [...grants, ...rules.values()].some(({ receipt }) => receipt === receiptId);

function settlementRefusals(
  settling: Watch,
  plan: Pick<AccessPlan, "state">,
  scope: OrganisationExecutionScope,
  isChangedByConsole: (rows: ShopRows) => boolean,
) {
  return {
    access_conflict: () =>
      settling.isDisturbed() ||
      settling.ever(
        ({ projectionRevision, fence }) =>
          projectionRevision !== plan.state.projectionRevision ||
          fence !== scope.fenceToken,
      ),
    access_write_failed: () =>
      settling.isDisturbed() || settling.ever(isChangedByConsole),
  };
}

function partsOf(worker: Worker, call: WorkerCall) {
  const { world, shop, ledger, random } = worker;
  const parts = policyParts(world, shop, call);
  const { activatePolicy } = parts.organisation;
  const { kv } = parts.bindings;
  let sinceActivation: Watch | undefined;
  return {
    ...parts,
    bindings: {
      ...parts.bindings,
      kv: {
        ...kv,
        put: (key: string, value: string) => {
          if (
            sinceActivation?.ever(({ policy }) => policy?.body === value) ===
            false
          )
            ledger.breaks(
              "copy_is_current",
              `${shop.name} copies an older policy`,
            );
          return kv.put(key, value);
        },
      } as KVNamespace,
    },
    organisation: {
      activatePolicy: async (input: Parameters<typeof activatePolicy>[0]) => {
        const activating = watch(worker);
        const held = ledger.objectFence(shop);
        const activated = await activatePolicy(input);
        await world.simulation.sleep(
          random.pick(ACTIVATION_ANSWERS_MS),
          "the activation answers",
        );
        sinceActivation = watch(worker);
        if (
          activated.ok &&
          sinceActivation.start.policy?.version !== input.snapshot.version
        )
          ledger.count("publication overtaken");
        const { fenceToken } = input.placement;
        hold(
          !activated.ok ||
            (activating.ever(({ fence }) => fence === fenceToken) &&
              [held, ledger.objectFence(shop)].includes(fenceToken)),
          "head_goes_on",
          () => `${shop.name} activated a policy of ${fenceToken}`,
        );
        return activated;
      },
    },
  };
}

async function publish(worker: Worker, call: WorkerCall): Promise<boolean> {
  const { world, shop, ledger } = worker;
  for (const waitMs of PUBLICATION_WAITS_MS) {
    if (waitMs > 0) await world.simulation.sleep(waitMs, "publish again");
    const publishing = watch(worker);
    const { rules, policy } = ledger.now(shop);
    const held = ledger.objectFence(shop);
    const published = await compilePublishAndActivateOrganisationPolicy(
      partsOf(worker, call),
    ).catch((error: unknown) => {
      ledger.broken(worker, error);
      return null;
    });
    if (published === null) continue;
    if (published.ok) {
      const { snapshot } = published.value;
      hold(
        ledger.policy(shop, snapshot.version)?.body ===
          JSON.stringify(snapshot),
        "policy_is_the_rows",
        () => `${shop.name} published version ${snapshot.version}`,
      );
      hold(
        publishing.ever(
          ({ policy: stored, copy }) =>
            stored?.version === snapshot.version && copy === stored.body,
        ),
        "policy_is_the_rows",
        () => `${shop.name} published ${snapshot.version} over a newer policy`,
      );
      const credentials = snapshot.egress.injections.map(
        ({ credentialRef }) => credentialRef,
      );
      const isUsable = (rows: ShopRows, id: string) =>
        rows.status === "active" &&
        rows.lifecycle === "active" &&
        rows.accounts.get(id)?.isConnected === true;
      hold(
        Object.values(shop.accounts).every((id) =>
          credentials.includes(`vault_${id}`)
            ? publishing.ever((rows) => isUsable(rows, id))
            : publishing.ever((rows) => !isUsable(rows, id)),
        ),
        "policy_is_the_rows",
        () => `${shop.name} published ${credentials.join()}`,
      );
      ledger.isAnswered(shop, rules);
      ledger.count("policy published");
      return true;
    }
    world.simulation.record(
      `${worker.name}: publish ${JSON.stringify(published.error)}`,
    );
    hold(
      publishing.isDisturbed() ||
        publishing.isCopyLate() ||
        publishing.ever(
          (rows) =>
            rows.fence !== publishing.start.fence ||
            rows.fence !== held ||
            rows.fence !== ledger.objectFence(shop) ||
            (rows.policy?.version ?? 0) >
              (policy?.version ?? 0) +
                (published.error.code === "policy_store_failed" ? 0 : 1),
        ) ||
        publishing.ever(({ copy }) => copy !== publishing.start.copy),
      "true_answer",
      () => `nobody else published but ${JSON.stringify(published.error)}`,
    );
  }
  ledger.count("policy not published");
  return false;
}

export async function applyDefaults(worker: Worker): Promise<void> {
  const { random, shop, ledger } = worker;
  for (let round = 0; round < 3; round += 1) {
    await pause(worker, 20 * HOUR);
    await oneOrTwo(worker, () =>
      ask(worker, "apply the defaults", async (db, call) => {
        const scope = await scopeFor(worker, db);
        if (scope === null) return false;
        const planning = watch(worker);
        const plan = await planAccessDefaults(scope);
        if (plan === null) {
          hold(planning.isDisturbed(), "true_answer", () => "no defaults plan");
          return false;
        }
        const missing = (rows: ShopRows) =>
          CAPABILITY_CATALOGUE.filter(
            ({ capabilityId }) => !rows.rules.has(capabilityId),
          ).length;
        hold(
          planning.ever((rows) => missing(rows) === plan.modes.length),
          "true_answer",
          () => `the plan holds ${plan.modes.length} modes`,
        );
        if (plan.modes.length + plan.grants.length === 0) return true;
        const settling = watch(worker);
        const settled = answer(
          worker,
          "settle the defaults",
          await settleAccessDefaults({
            scope,
            plan,
            mutation: mutationOf(
              worker,
              "access.defaults",
              unversioned(random.unit().toString(36)),
              scope.fenceToken,
            ),
          }),
          settlementRefusals(settling, plan, scope, () => false),
        );
        if (settled === undefined) return false;
        hold(
          ledger.hasDefaults(ledger.now(shop)),
          "true_answer",
          () => `${shop.name} has no complete defaults`,
        );
        ledger.count("defaults applied");
        return publish(worker, call);
      }),
    );
  }
}

export async function openChannels(worker: Worker): Promise<void> {
  const { random, world, shop, ledger } = worker;
  for (let round = 0; round < 4; round += 1) {
    await pause(worker, 16 * HOUR);
    const channel = await channelOf(shop, random.pick(CONVERSATIONS));
    await oneOrTwo(worker, () =>
      ask(worker, `open ${channel.conversationId}`, async (db) => {
        const scope = await scopeFor(worker, db);
        if (scope === null) return false;
        const opening = watch(worker);
        await world.simulation.sleep(
          random.between(0, random.pick([2_000, 3 * HOUR])),
          "open it",
        );
        await db.batch([
          ...prepareSlackConversationBaselineGrants({
            source: db,
            admission: { kind: "organisation_execution", scope },
            materializationReceiptId: `console_${scope.fenceToken}`,
            now: world.simulation.nowMs(),
            ...channel,
          }),
        ]);
        hold(
          opening.ever(({ fence }) => fence !== scope.fenceToken) ||
            CHANNEL_CAPABILITIES.every((capabilityId) =>
              ledger
                .now(shop)
                .grants.some(
                  ({ grantId, subject, target }) =>
                    grantId.startsWith(channel.grantId) &&
                    target.capabilityId === capabilityId &&
                    subject.kind === "conversation" &&
                    subject.conversationId === channel.conversationId,
                ),
            ),
          "true_answer",
          () => `${channel.conversationId} has no grants`,
        );
        ledger.count("channel opened");
        return true;
      }),
    );
  }
}

export async function activateShop(worker: Worker): Promise<void> {
  const { shop, ledger } = worker;
  if (ledger.now(shop).policy !== null) return;
  await pause(worker, 24 * HOUR);
  while (ledger.now(shop).policy === null) {
    await pause(worker, 2 * HOUR);
    await ask(worker, "activate the shop", (_, call) => publish(worker, call));
  }
}

export async function manageMembers(worker: Worker): Promise<void> {
  const { random, shop, ledger } = worker;
  for (let round = random.between(4, 9); round > 0; round -= 1) {
    await pause(worker, 12 * HOUR);
    const person = random.pick(PEOPLE);
    const member = ledger
      .now(shop)
      .members.find(({ userId }) => userId === person.userId);
    if (member?.isActive === false) joinAgain(worker, person.userId);
    else if (random.chance(0.35))
      await oneOrTwo(worker, () => removeMember(worker, person.userId));
    else {
      const role = random.pick(ROLES);
      await oneOrTwo(worker, () => changeRole(worker, person.userId, role));
    }
  }
}

function joinAgain({ world, shop, random, ledger }: Worker, userId: string) {
  world.database
    .prepare(
      `UPDATE service_role_grant SET role = ?, status = 'active', revoked_at = NULL
        WHERE organisation_id = ? AND user_id = ?`,
    )
    .run(random.pick(ROLES), shop.organisationId, userId);
  ledger.count("member joined again");
}

function memberMutation(
  worker: Worker,
  operation: string,
  fenceToken?: string,
) {
  const { shop, ledger, world } = worker;
  const mutation = mutationOf(
    worker,
    operation,
    {
      ...unversioned(world.simulation.nextId(`${worker.name} key`)),
      kind: "configuration_versioned",
      expectedConfigurationVersion: ledger.now(shop).configurationVersion,
    } as const,
    fenceToken,
  );
  return { mutation, now: world.simulation.nowMs() };
}

type MemberMutation = ReturnType<typeof memberMutation>["mutation"];

function memberRefusals(
  changing: Watch,
  userId: string,
  { boundary, scope }: MemberMutation,
) {
  const roleIn = ({ members }: ShopRows, id: string) =>
    members.find((member) => member.isActive && member.userId === id)?.role;
  return {
    organisation_membership_not_found: () =>
      changing.ever((rows) => roleIn(rows, userId) === undefined),
    configuration_version_conflict: () =>
      changing.ever(
        ({ configurationVersion }) =>
          configurationVersion !== boundary.expectedConfigurationVersion,
      ),
    organisation_owner_required: () =>
      changing.ever((rows) => roleIn(rows, scope.userId) !== "owner"),
    organisation_final_owner_required: () =>
      changing.ever(
        ({ members }) =>
          members.filter(({ isActive, role }) => isActive && role === "owner")
            .length === 1,
      ),
    organisation_lifecycle_conflict: () =>
      changing.ever(({ lifecycle }) => lifecycle !== "active"),
  };
}

async function changeRole(
  worker: Worker,
  userId: (typeof PEOPLE)[number]["userId"],
  nextRole: (typeof ROLES)[number],
): Promise<void> {
  const { shop, ledger } = worker;
  await ask(worker, `make ${userId} ${nextRole}`, async (db) => {
    const { mutation, now } = memberMutation(worker, "member.role_set");
    const changing = watch(worker);
    const changed = answer(
      worker,
      "change a role",
      await changeOrganisationServiceRole({
        db,
        organisationId: shop.organisationId,
        targetUserId: userId,
        nextRole,
        changedByUserId: mutation.scope.userId,
        mutation,
        now,
      }),
      memberRefusals(changing, userId, mutation),
    );
    if (changed === undefined) return false;
    hold(
      changing.ever(({ members }) =>
        members.some(
          (member) =>
            member.isActive &&
            member.userId === userId &&
            member.role === nextRole,
        ),
      ),
      "true_answer",
      () => `${userId} has another role than ${nextRole}`,
    );
    ledger.count("role changed");
    return true;
  });
}

async function removeMember(
  worker: Worker,
  userId: (typeof PEOPLE)[number]["userId"],
): Promise<void> {
  const { ledger, shop } = worker;
  await ask(worker, `remove ${userId}`, async (db) => {
    const scope = await scopeFor(worker, db);
    if (scope === null) return false;
    const { mutation, now } = memberMutation(
      worker,
      "member.remove",
      scope.fenceToken,
    );
    const changing = watch(worker);
    const removed = answer(
      worker,
      "remove a member",
      await revokeOrganisationMembership({
        execution: scope,
        organisationId: shop.organisationId,
        targetUserId: userId,
        revokedByUserId: mutation.scope.userId,
        mutation,
        now,
      }).catch((error: unknown) => {
        if (changing.always(({ fence }) => fence === scope.fenceToken))
          throw error;
        return { ok: false, error: "moved" } as const;
      }),
      { ...memberRefusals(changing, userId, mutation), moved: () => true },
    );
    if (removed === undefined) return false;
    hold(
      changing.ever(({ members }) =>
        members.some((member) => member.userId === userId && !member.isActive),
      ),
      "true_answer",
      () => `${userId} is still a member`,
    );
    ledger.count("member removed");
    return true;
  });
}

export async function keepConsole(worker: Worker): Promise<void> {
  const { random, world, shop, ledger } = worker;
  for (let round = random.between(12, 20); round > 0; round -= 1) {
    await pause(worker, 5 * HOUR);
    const nowMs = world.simulation.nowMs();
    const provenance = {
      kind: "operator",
      userId: PEOPLE[0]?.userId ?? "",
      mutationReceiptId: `console_${round}`,
    } as const;
    const grantId = `grant_console_${random.between(1, 4)}`;
    const act = random.pick(["grant", "revoke", "mode"] as const);
    if (act === "grant") {
      const { subject, target } = consoleGrant(worker);
      await oneOrTwo(worker, () =>
        ask(worker, `console grants ${grantId}`, async (db) => {
          const granting = watch(worker);
          const created = answer(
            worker,
            "create a grant",
            await createAccessGrant({
              db,
              organisationId: shop.organisationId,
              grantId,
              subject,
              target,
              provenance,
              now: nowMs,
            }),
            {
              access_grant_store_failed: () =>
                granting.isDisturbed() ||
                granting.ever(
                  ({ grants, accounts }) =>
                    grants.some((grant) => grant.grantId === grantId) ||
                    !isGrantable(accounts, target),
                ),
            },
          );
          if (created === undefined) return false;
          hold(
            granting.ever(({ grants }) =>
              grants.some(
                (grant) =>
                  grant.grantId === grantId &&
                  grant.fixed ===
                    `${JSON.stringify(created.subject)} ${JSON.stringify(created.target)}`,
              ),
            ) && granting.ever(({ accounts }) => isGrantable(accounts, target)),
            "true_answer",
            () => `${grantId} is another grant`,
          );
          ledger.count("console grant");
          return true;
        }),
      );
    } else if (act === "revoke") {
      const { grants } = ledger.now(shop);
      const ended = random.chance(0.6)
        ? activeGrant(random, grants).grantId
        : grantId;
      const known = grants.find((grant) => grant.grantId === ended);
      const expectedRevision =
        known === undefined || random.chance(0.2)
          ? random.between(0, 3)
          : known.revision;
      await oneOrTwo(worker, () =>
        ask(worker, `console revokes ${ended}`, async (db) => {
          const revoking = watch(worker);
          const grantIn = ({ grants }: ShopRows) =>
            grants.find((grant) => grant.grantId === ended);
          const revoked = answer(
            worker,
            "revoke a grant",
            await revokeAccessGrant({
              db,
              organisationId: shop.organisationId,
              grantId: ended,
              expectedRevision,
              reason: "The console ends it.",
              now: nowMs,
            }),
            {
              access_grant_not_found: () =>
                revoking.ever((rows) => grantIn(rows) === undefined),
              access_grant_revision_conflict: () =>
                expectedRevision < 1 ||
                revoking.ever(
                  (rows) => grantIn(rows)?.revision !== expectedRevision,
                ),
              access_grant_invalid_transition: () =>
                revoking.ever((rows) => grantIn(rows)?.isActive === false),
              access_grant_store_failed: revoking.isDisturbed,
            },
          );
          if (revoked === undefined) return false;
          hold(
            revoked.lifecycle.kind === "revoked" &&
              grantIn(ledger.now(shop))?.isActive === false &&
              revoking.ever((rows) => {
                const grant = grantIn(rows);
                return (
                  grant?.isActive === true &&
                  grant.revision === expectedRevision
                );
              }),
            "true_answer",
            () => `${ended} is not revoked`,
          );
          ledger.count("console revocation");
          return true;
        }),
      );
    } else await changeModeWithoutPublication(worker, provenance, nowMs);
  }
}

function consoleGrant(
  worker: Worker,
): Readonly<{ subject: GrantSubject; target: AccessGrantTarget }> {
  const { random, shop, world, ledger } = worker;
  const wanted = grantTarget(shop, random);
  const held = activeGrant(random, ledger.now(shop).grants);
  if (random.chance(0.4)) return held;
  const target = random.chance(0.3)
    ? held.target
    : wanted.kind === "file_resource" && random.chance(0.3)
      ? { ...wanted, integrationAccountId: shop.accounts.gmail }
      : wanted;
  const subject = grantSubject(worker);
  return {
    target,
    subject:
      subject.kind === "conversation"
        ? {
            ...subject,
            integrationAccountId: random.pick(world.shops).accounts
              .slack as never,
          }
        : subject,
  };
}

const isGrantable = (
  accounts: ShopRows["accounts"],
  target: AccessGrantTarget,
) => {
  if (target.kind !== "file_resource") return true;
  const account = accounts.get(target.integrationAccountId);
  return account?.provider === "google_drive" && account.isActive;
};

async function changeModeWithoutPublication(
  worker: Worker,
  provenance: Readonly<{
    kind: "operator";
    userId: string;
    mutationReceiptId: string;
  }>,
  nowMs: number,
): Promise<void> {
  const { random, ledger, shop } = worker;
  const capabilityId = anyCapability(random);
  const mode = random.pick(MODES);
  const ruleIn = ({ rules }: ShopRows) => rules.get(capabilityId);
  const expectedRevision = random.chance(0.8)
    ? (ruleIn(ledger.now(shop))?.revision ?? 1)
    : random.between(1, 3);
  await oneOrTwo(worker, () =>
    ask(worker, `console sets ${capabilityId} ${mode}`, async (db) => {
      const scope = await scopeFor(worker, db);
      if (scope === null) return false;
      const changing = watch(worker);
      const changed = answer(
        worker,
        "set a mode",
        await writeOrganisationCapabilityPolicy({
          scope,
          write: {
            kind: "change",
            capabilityId,
            expectedRevision,
            mode,
            provenance: {
              ...provenance,
              mutationReceiptId: `console_${scope.fenceToken}`,
            },
            now: nowMs,
          },
        }),
        {
          capability_policy_placement_conflict: () =>
            changing.isDisturbed() ||
            changing.ever(({ fence }) => fence !== scope.fenceToken),
          capability_policy_revision_conflict: () =>
            changing.ever(
              (rows) => ruleIn(rows)?.revision !== expectedRevision,
            ),
          capability_policy_invalid: () => mode === "approval_required",
          capability_policy_store_failed: changing.isDisturbed,
        },
      );
      if (changed === undefined) return false;
      hold(
        changing.ever(
          (rows) =>
            ruleIn(rows)?.revision === expectedRevision + 1 &&
            ruleIn(rows)?.mode === mode,
        ),
        "true_answer",
        () => `${capabilityId} is not ${mode}`,
      );
      ledger.count("console mode");
      return true;
    }),
  );
}

export async function chooseApprovers(worker: Worker): Promise<void> {
  const { random, world, shop, ledger } = worker;
  for (let round = 0; round < 6; round += 1) {
    await pause(worker, 12 * HOUR);
    const personId = random.pick([
      ...PEOPLE.map((person) => person.personId),
      ...world.shops.map(onlyPersonOf),
    ]);
    const operation = random.pick(["grant", "grant", "revoke"] as const);
    const isHere = ledger.people(shop).includes(personId);
    await oneOrTwo(worker, () =>
      ask(worker, `${operation} approval to ${personId}`, async (db) => {
        const choosing = watch(worker);
        const chosen = answer(
          worker,
          "choose an approver",
          await configurePersonRole(db, {
            organisationId: shop.organisationId,
            personId: personId as never,
            operation,
            role: "approve",
            requestId: `request_${round}` as never,
            now: world.simulation.nowMs(),
          }),
          { person_not_found: () => !isHere },
        );
        if (chosen === undefined) return true;
        hold(
          isHere &&
            choosing.ever(
              ({ approvers }) =>
                approvers.includes(personId) === (operation === "grant"),
            ) &&
            choosing.ever(({ approverAudits }) =>
              approverAudits.includes(chosen.auditId),
            ),
          "true_answer",
          () => `${operation} for ${personId} is not done`,
        );
        return true;
      }),
    );
    await ask(worker, "list the approvers", async (db) => {
      const reading = watch(worker);
      const listed = await listOrganisationPersonRoles(db, shop.organisationId);
      const text = listed.ok
        ? JSON.stringify(
            listed.value.map(({ personId, roles }) => [personId, roles.length]),
          )
        : "refused";
      hold(
        reading.ever(
          ({ approvers }) =>
            JSON.stringify(
              ledger
                .people(shop)
                .map((id) => [id, approvers.includes(id) ? 1 : 0]),
            ) === text,
        ),
        "one_organisation",
        () => `${shop.name} lists ${text}`,
      );
      ledger.count("approvers listed");
      return true;
    });
  }
}

export async function disturbShop(worker: Worker): Promise<void> {
  const { random, world, shop } = worker;
  const { simulation, database } = world;
  const write = (statement: string, ...values: (string | number)[]) =>
    database.prepare(statement).run(...values, shop.organisationId);
  const changeAccount = (provider: string, lifecycle: string) =>
    write(
      `UPDATE integration_account SET lifecycle = ?,
              lifecycle_reason_code = CASE WHEN ?1 = 'active' THEN NULL ELSE 'provider_says_so' END
        WHERE integration_account_id = ? AND organisation_id = ?`,
      lifecycle,
      provider,
    );
  for (let round = random.between(7, 14); round > 0; round -= 1) {
    await pause(worker, 7 * HOUR);
    const kind = random.pick([
      "placement",
      "placement",
      "placement",
      "suspension",
      "archive",
      "account",
      "account",
      "account",
      "credential",
      "credential",
      "workflow",
      "workflow",
      "budget",
      "copy",
    ] as const);
    const shortly = () =>
      simulation.sleep(
        random.between(0, random.pick([500, 5_000, 40 * MINUTE, 3 * HOUR])),
        `${kind} goes on`,
      );
    simulation.record(`${shop.name}: ${kind} changes`);
    switch (kind) {
      case "placement":
        await movePlacement(worker, shortly);
        break;
      case "suspension":
        write(
          "UPDATE organisation SET status = ? WHERE organisation_id = ?",
          random.pick(["suspended", "deleted"]),
        );
        await shortly();
        write(
          "UPDATE organisation SET status = 'active' WHERE organisation_id = ?",
        );
        break;
      case "archive": {
        const change = (lifecycle: string, ...times: (number | null)[]) =>
          database
            .prepare(
              `UPDATE organisation_onboarding SET lifecycle = ?, activated_at = ?,
                      activation_receipt_id = CASE WHEN ?2 IS NULL THEN NULL ELSE 'receipt_activation' END,
                      archived_at = ?, purge_after = ?
                WHERE organisation_id = ?`,
            )
            .run(lifecycle, ...times, shop.organisationId);
        change("archived", null, 1, 2);
        await shortly();
        change("active", 1, null, null);
        break;
      }
      case "account": {
        const account = accountOf(worker);
        changeAccount(account, random.pick(["degraded", "reauth_required"]));
        await shortly();
        if (random.chance(0.7)) await pause(worker, 18 * HOUR);
        changeAccount(account, "active");
        break;
      }
      case "credential": {
        const connection = `connection_${accountOf(worker)}`;
        const change = (lifecycle: string, connectionState: string) => {
          write(
            `UPDATE provider_credential_generation SET lifecycle = ?,
                    superseded_at = CASE WHEN ?1 = 'active' THEN NULL ELSE 2 END
              WHERE provider_connection_id = ? AND organisation_id = ?`,
            lifecycle,
            connection,
          );
          write(
            "UPDATE provider_connection SET lifecycle = ? WHERE provider_connection_id = ? AND organisation_id = ?",
            connectionState,
            connection,
          );
        };
        change(
          random.pick(["active", "superseded"]),
          random.pick(["active", "reauth_required"]),
        );
        await shortly();
        change("active", "active");
        break;
      }
      case "workflow":
        write(
          `UPDATE cue_subscription SET version = version + ?, enabled = ?
            WHERE subscription_id = ? AND organisation_id = ?`,
          random.between(0, 1),
          random.chance(0.7) ? 1 : 0,
          random.pick(WORKFLOWS),
        );
        break;
      case "budget":
        write(
          "UPDATE workspace_ai_budget SET revision = revision + 1 WHERE organisation_id = ?",
        );
        await shortly();
        write(
          "UPDATE workspace_ai_budget SET applied_revision = revision WHERE organisation_id = ?",
        );
        break;
      case "copy":
        breakCopy(worker);
        break;
    }
  }
}

const accountOf = ({ random, shop: { accounts } }: Worker): string =>
  random.pick(Object.values(accounts));

async function movePlacement(
  { world, shop, random }: Worker,
  shortly: () => Promise<void>,
): Promise<void> {
  const { database } = world;
  const { organisationId } = shop;
  const last = database
    .prepare(
      "SELECT MAX(placement_epoch) AS epoch FROM organisation_placement WHERE organisation_id = ?",
    )
    .get(organisationId);
  const epoch = Number(last?.epoch) + 1;
  database
    .prepare(
      `UPDATE organisation_placement SET status = 'retired', frozen_at = 2, retired_at = 2
        WHERE organisation_id = ? AND status = 'active'`,
    )
    .run(organisationId);
  if (random.chance(0.4)) await shortly();
  insertRow(database, "organisation_placement", {
    organisation_id: organisationId,
    ...placementRow(epoch),
  });
  if (random.chance(0.6)) await shortly();
  moveObject(shop, epoch);
}

function breakCopy({ world, shop, random, ledger }: Worker): void {
  const key = `policy:${shop.organisationId}:latest`;
  const older = ledger.policy(
    shop,
    Math.max(1, (ledger.now(shop).policy?.version ?? 1) - 1),
  );
  const { policy, copy } = ledger.now(shop);
  const newer = JSON.stringify({
    ...(JSON.parse(policy?.body ?? "{}") as object),
    version: (policy?.version ?? 0) + 1,
  });
  const other = world.shops.find(({ name }) => name !== shop.name) ?? shop;
  const broken = random.pick([
    "{",
    older?.body ?? "{}",
    newer,
    ledger.now(other).policy?.body ?? "{}",
  ]);
  if (copy === null)
    insertRow(world.database, "simulated_key_value", {
      key,
      value: broken,
      written_at: 0,
    });
  else
    world.database
      .prepare("UPDATE simulated_key_value SET value = ? WHERE key = ?")
      .run(broken, key);
}

export async function reconcile(worker: Worker): Promise<never> {
  const { world, shop, ledger } = worker;
  for (;;) {
    await pause(worker, 3 * HOUR);
    await world.worker
      .run(`worker ${worker.name}`, async (call) => {
        const reconciling = watch(worker);
        const { rules } = ledger.now(shop);
        const settled = await reconcileOrganisationPolicyPublication(
          partsOf(worker, call),
        );
        if (settled.ok)
          hold(
            reconciling.ever(
              ({ policy }) =>
                policy?.version === settled.value.snapshot.version,
            ),
            "policy_is_the_rows",
            () => `${shop.name} settled ${settled.value.snapshot.version}`,
          );
        ledger.count(
          settled.ok ? `settled from ${settled.value.source}` : "not settled",
        );
        if (settled.ok && settled.value.source === "compiled")
          ledger.isAnswered(shop, rules);
      })
      .catch((error: unknown) => ledger.broken(worker, error));
  }
}
