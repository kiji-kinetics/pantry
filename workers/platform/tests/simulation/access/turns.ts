import {
  authorizeCapabilityUse,
  compileTurnAuthority,
  currentGrantedCapabilityIds,
} from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import {
  encodeCapabilityKey,
  type CapabilityDefinition,
} from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { loadOrganisationPolicyOrDefaultDeny } from "@kiji-kinetics/authority/policy-snapshot";
import {
  createCurrentObservedSourceFlowLabel,
  createCurrentSourceFlowLabel,
  integrationResourceScopeForGrant,
} from "@kiji-kinetics/authority/policy/index";
import {
  buildControlAuthority,
  buildDirectSlackAuthority,
  buildSharedSlackAuthority,
  buildWorkflowAuthority,
  refreshSlackRequestAuthority,
} from "@kiji-kinetics/authority/request-authority/index";
import type {
  AuthorityPartition,
  OrganisationAdmissionAction,
  OrganisationUserAuthority,
  RequestAuthority,
} from "@kiji-kinetics/contracts";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import {
  issueControlSession,
  renewControlSession,
  revokeControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  acceptedExecutionAuthority,
  createOrganisationAccess,
  type OrganisationAccessFence,
} from "@kiji-kinetics/tenancy/organisation-access/access";

import {
  requireChannelId,
  requireConnectorId,
  requireIntegrationAccountId,
} from "../../test-ids";
import { ask, pause } from "../callers";
import { HOUR, MINUTE } from "../support";
import {
  answer,
  hold,
  scopeFor,
  watch,
  type Watch,
  type Worker,
} from "./ledger";
import {
  allows,
  grantsOf,
  isAdmitted,
  isCurrentSubject,
  isLive,
  isOneOf,
  marksOf,
  rightsOf,
  type Grant,
  type Policy,
  type ShopRows,
} from "./model";
import {
  CONTROLLED_CAPABILITIES,
  CONVERSATIONS,
  PUBLIC_CONVERSATION,
  FILES,
  LABELS,
  PEOPLE,
  ROLES,
  WORKFLOWS,
  policyParts,
} from "./world";

type Question = Readonly<{
  authority: RequestAuthority;
  userAuthority: OrganisationUserAuthority;
  action: OrganisationAdmissionAction;
}>;

type Turn = Question &
  Readonly<{
    fence: OrganisationAccessFence;
    partition: AuthorityPartition;
    policy: Policy;
    marks: string;
    rights: string;
    grantIds: readonly string[];
    definitions: readonly CapabilityDefinition[];
  }>;

const FORGERIES = [
  "other_shop",
  "added_right",
  "unsealed_right",
  "raised_role",
  "other_key",
  "other_person",
  "other_policy",
] as const;
type Forgery = (typeof FORGERIES)[number];

export async function takeTurns(worker: Worker): Promise<void> {
  const { random, world, ledger, name } = worker;
  for (let round = random.between(6, 12); round > 0; round -= 1) {
    await pause(worker, 7 * HOUR);
    const question = questionOf(worker);
    const turn = await ask(worker, "start a turn", () =>
      startTurn(worker, question),
    );
    if (turn === undefined || turn === null) continue;
    ledger.count(`${turn.authority.kind} turn`);
    for (let uses = random.between(1, 4); uses > 0; uses -= 1) {
      await world.simulation.sleep(
        random.between(0, random.pick([500, 2_000, 20_000, 40 * MINUTE])),
        `${name} thinks`,
      );
      const act = random.pick([useRight, useRight, forgeRight, readSource]);
      await act(worker, turn);
    }
  }
}

function questionOf({ random, shop, ledger, world }: Worker): Question {
  const rows = ledger.now(shop);
  const person = random.pick(PEOPLE);
  const member = rows.members.find(({ userId }) => userId === person.userId);
  const membershipRevision = Math.max(
    1,
    rows.configurationVersion - (random.chance(0.1) ? 1 : 0),
  );
  const { organisationId } = random.chance(0.97)
    ? shop
    : random.pick(world.shops);
  const asker = {
    organisationId,
    requesterPersonId: person.personId as never,
    membershipRevision,
    role: random.chance(0.9) ? (member?.role ?? "viewer") : random.pick(ROLES),
  };
  const slack = {
    ...asker,
    integrationAccountId: requireIntegrationAccountId(shop.accounts.slack),
    connectorId: requireConnectorId(`connector_slack_${shop.accounts.slack}`),
    conversationId: requireChannelId(random.pick(CONVERSATIONS)),
  };
  const execution = acceptedExecutionAuthority("session", "turn");
  const action = random.pick([
    "execute",
    "execute",
    "execute",
    "disclose",
    "replay",
    "restore",
  ] as const);
  const kind = random.pick([
    "direct",
    "shared",
    "control",
    "control",
    "workflow",
  ] as const);
  switch (kind) {
    case "direct":
    case "shared":
      return {
        authority:
          kind === "direct"
            ? buildDirectSlackAuthority(slack).requestAuthority
            : buildSharedSlackAuthority(slack).requestAuthority,
        userAuthority: random.chance(0.5)
          ? execution
          : {
              kind: "authenticated_provider_event",
              provider: "slack",
              nativeEventId: "event_1",
              nativeIntegrationAccountId: shop.accounts.slack,
              nativeWorkspaceId: "T_shop",
              nativeExternalUserId: person.name,
            },
        action,
      };
    case "control": {
      const sessions = [...ledger.history.now.sessions.values()].filter(
        ({ userId }) => userId === person.userId || random.chance(0.05),
      );
      const usable = sessions.filter(
        ({ isRevoked, expiresAt }) =>
          !isRevoked && expiresAt > world.simulation.nowMs(),
      );
      const choices =
        usable.length > 0 && random.chance(0.8) ? usable : sessions;
      return {
        authority: buildControlAuthority({
          ...asker,
          userId: random.chance(0.95)
            ? person.userId
            : random.pick(PEOPLE).userId,
        }).requestAuthority,
        userAuthority:
          choices.length > 0 && random.chance(0.8)
            ? {
                kind: "authenticated_session",
                nativeSessionId: random.pick(choices).sessionId,
              }
            : execution,
        action,
      };
    }
    case "workflow": {
      const workflowId = random.pick(WORKFLOWS);
      const current = rows.workflows.get(workflowId)?.version ?? 1;
      return {
        authority: buildWorkflowAuthority({
          organisationId,
          workflowId,
          workflowRevision: random.chance(0.9)
            ? current
            : random.between(1, current + 1),
        }).requestAuthority,
        userAuthority: execution,
        action,
      };
    }
  }
}

function sessionReasons(asked: Watch, question: Question, nowMs: number) {
  const { authority, userAuthority } = question;
  if (
    userAuthority.kind !== "authenticated_session" ||
    authority.kind !== "control"
  )
    return { isGood: true, isBad: false };
  const states = asked.sessions(userAuthority.nativeSessionId);
  const isOurs = (state: (typeof states)[number]) =>
    state !== undefined &&
    !state.isRevoked &&
    state.userId === authority.userId;
  return {
    isGood: states.some(
      (state) => isOurs(state) && (state?.expiresAt ?? 0) > asked.sinceMs,
    ),
    isBad: states.some(
      (state) => !isOurs(state) || (state?.expiresAt ?? 0) <= nowMs,
    ),
  };
}

const hasNoPolicy = ({ policy }: ShopRows) => policy === null;

const isForbiddenAction = ({ userAuthority, action }: Question) =>
  userAuthority.kind === "authenticated_provider_event" && action !== "execute";

function liveReasons(
  worker: Worker,
  asked: Watch,
  question: Question,
  fenceToken: string,
) {
  const { authority, action } = question;
  const nowMs = worker.world.simulation.nowMs();
  return {
    request_authority_invalid: () =>
      authority.organisationId !== worker.shop.organisationId,
    request_authority_superseded: () =>
      isForbiddenAction(question) ||
      sessionReasons(asked, question, nowMs).isBad ||
      asked.ever(
        (rows) =>
          !isLive(rows, authority) || !isAdmitted(rows, authority, action),
      ),
    request_authority_unavailable: () =>
      asked.isDisturbed() || asked.ever(({ fence }) => fence !== fenceToken),
    organisation_policy_unavailable: () =>
      asked.isDisturbed() || asked.ever(hasNoPolicy),
    access_grants_unavailable: asked.isDisturbed,
  };
}

function holdLive(
  worker: Worker,
  asked: Watch,
  question: Question,
  fenceToken: string,
): void {
  const { authority, action } = question;
  const nowMs = worker.world.simulation.nowMs();
  hold(
    authority.organisationId === worker.shop.organisationId &&
      !isForbiddenAction(question) &&
      sessionReasons(asked, question, nowMs).isGood &&
      asked.ever((rows) => isLive(rows, authority)) &&
      asked.ever((rows) => isAdmitted(rows, authority, action)) &&
      asked.ever(({ fence }) => fence === fenceToken),
    "right_is_held",
    () => ({ name: worker.name, question, now: asked.start.members }),
  );
}

async function startTurn(
  worker: Worker,
  asked: Question,
): Promise<Turn | null> {
  const { world, shop, ledger, name } = worker;
  const turn = await world.worker.run(`worker ${name}`, async (call) => {
    const db = call.database as never;
    const scope = await scopeFor(worker, db);
    if (scope === null) return null;
    const question = await refreshed(worker, db, asked);
    const loaded = await loadPolicy(worker, () =>
      loadOrganisationPolicyOrDefaultDeny(policyParts(world, shop, call)),
    );
    const { authority } = question;
    const compiling = watch(worker);
    const compiled = answer(
      worker,
      `start a ${authority.kind} turn`,
      await compileTurnAuthority({
        db,
        accountAccess: scope.accountAccess,
        organisationId: shop.organisationId,
        requestAuthority: authority,
        userAuthority: question.userAuthority,
        action: question.action,
        policy: { version: loaded.version },
      }),
      {
        ...liveReasons(worker, compiling, question, scope.fenceToken),
        organisation_policy_superseded: () =>
          compiling.ever(({ policy }) => policy?.version !== loaded.version),
      },
    );
    if (compiled === undefined) return null;
    holdLive(worker, compiling, question, scope.fenceToken);
    const { selectedGrants, capabilities } = compiled.effectiveGrantSet;
    const policy = ledger.policy(shop, loaded.version);
    const marks = marksOf(
      selectedGrants.map(({ grantId, lifecycle }) => ({
        grantId,
        revision: lifecycle.revision,
      })),
    );
    const rights = rightsOf(
      capabilities.map(({ definition }) => ({ target: definition })),
      policy,
    );
    hold(
      policy !== null &&
        compiling.ever((rows) => rows.policy === policy) &&
        compiling.ever((rows) => {
          const held = grantsOf(rows, authority);
          return marksOf(held) === marks && rightsOf(held, policy) === rights;
        }),
      "right_is_held",
      () => ({ name, authority, marks, rights, version: policy?.version }),
    );
    return {
      ...question,
      fence: {
        placementEpoch: scope.placement.placementEpoch,
        placementCellId: scope.placement.placementCellId,
        fenceToken: scope.fenceToken,
      },
      partition: compiled.authorityPartition,
      policy,
      marks,
      rights,
      grantIds: selectedGrants.map(({ grantId }) => grantId),
      definitions: capabilities.map(({ definition }) => definition),
    };
  });
  return turn;
}

async function refreshed(
  worker: Worker,
  db: never,
  question: Question,
): Promise<Question> {
  const { authority } = question;
  if (
    (authority.kind !== "direct_conversation" &&
      authority.kind !== "shared_conversation") ||
    authority.organisationId !== worker.shop.organisationId ||
    worker.random.chance(0.5)
  )
    return question;
  const reading = watch(worker);
  const current = await refreshSlackRequestAuthority(db, authority);
  const memberIn = ({ members }: ShopRows) =>
    members.find(
      ({ personId, isActive }) =>
        isActive && personId === authority.requesterPersonId,
    );
  const currentIn = (rows: ShopRows) => ({
    ...authority,
    role: memberIn(rows)?.role ?? "none",
    membershipRevision: rows.configurationVersion,
  });
  if (current === null) {
    const { configurationVersion } = reading.start;
    hold(
      reading.ever(
        (rows) =>
          rows.configurationVersion !== configurationVersion ||
          memberIn(rows)?.role !== memberIn(reading.start)?.role ||
          !isLive(rows, currentIn(rows)),
      ),
      "holder_is_not_refused",
      () => `${worker.name} got no current authority`,
    );
    return question;
  }
  hold(
    reading.ever(
      (rows) =>
        canonicalJson(currentIn(rows)) === canonicalJson(current) &&
        isLive(rows, current),
    ),
    "right_is_held",
    () => ({ current }),
  );
  return { ...question, authority: current };
}

async function loadPolicy(
  worker: Worker,
  load: () => ReturnType<typeof loadOrganisationPolicyOrDefaultDeny>,
): Promise<Readonly<{ version: number }>> {
  const { ledger, shop } = worker;
  const loading = watch(worker);
  const { snapshot, source } = await load();
  ledger.count(`policy from ${source}`);
  if (source === "default_deny") {
    hold(
      loading.isDisturbed() ||
        loading.isCopyLate() ||
        loading.ever(
          ({ policy, copy, isBudgetApplied }) =>
            !isBudgetApplied || copy !== policy?.body,
        ) ||
        loading.ever(({ policy }) => policy !== loading.start.policy),
      "holder_is_not_refused",
      () => `${shop.name} has a good policy copy`,
    );
    hold(
      snapshot.authz.allowedTools.length === 0 &&
        snapshot.conversationRisk.outputScreeningMode === "hold" &&
        snapshot.egress.allowedHosts.length === 0,
      "right_is_held",
      () => "the policy of a refusal allows something",
    );
    return { version: worker.random.chance(0.5) ? 0 : versionOf(worker) };
  }
  hold(
    loading.ever(({ policy }) => policy?.body === JSON.stringify(snapshot)) &&
      loading.ever(({ isBudgetApplied }) => isBudgetApplied),
    "policy_is_the_rows",
    () => `${shop.name} loaded version ${snapshot.version}`,
  );
  return snapshot;
}

const versionOf = ({ ledger, shop }: Worker) =>
  ledger.now(shop).policy?.version ?? 0;

async function useRight(worker: Worker, turn: Turn): Promise<void> {
  const { random } = worker;
  const requested = Array.from({ length: random.between(1, 2) }, () =>
    turn.definitions.length > 0 && random.chance(0.8)
      ? narrowed(random.pick(turn.definitions), worker)
      : anyRight(worker),
  );
  await authorize(worker, turn, requested);
}

function narrowed(
  definition: CapabilityDefinition,
  { random }: Worker,
): CapabilityDefinition {
  return definition.kind === "provider_resource" && random.chance(0.5)
    ? { ...definition, resourceScope: random.pick(LABELS) }
    : definition;
}

function anyRight({ random, shop, world }: Worker): CapabilityDefinition {
  const { accounts } = random.chance(0.8) ? shop : random.pick(world.shops);
  const capabilityId = random.pick(CONTROLLED_CAPABILITIES);
  if (capabilityId === CAPABILITY_KEYS.emailMailboxRead)
    return {
      kind: "provider_resource",
      capabilityId,
      capabilityVersion: 1,
      integrationAccountId: accounts.gmail,
      resourceScope: random.pick(LABELS),
    };
  const providerFileId = random.pick(FILES);
  return capabilityId === CAPABILITY_KEYS.fileRead
    ? {
        kind: "file_resource",
        capabilityId,
        capabilityVersion: 1,
        integrationAccountId: accounts.google_drive,
        scope: { kind: "gdrive_file", providerFileId, name: providerFileId },
      }
    : { kind: "platform_capability", capabilityId, capabilityVersion: 1 };
}

async function authorize(
  worker: Worker,
  turn: Turn,
  requested: readonly CapabilityDefinition[],
  forgery?: Forgery,
): Promise<void> {
  const { shop, ledger, name, random } = worker;
  const { authority, partition, policy, marks, rights } = turn;
  const isHeldFence = random.chance(0.3);
  await ask(
    worker,
    `use ${requested.map(encodeCapabilityKey).join()}`,
    async (db) => {
      const scope = isHeldFence ? null : await scopeFor(worker, db);
      if (scope === null && !isHeldFence) return false;
      const fenceToken = scope?.fenceToken ?? turn.fence.fenceToken;
      const asked = watch(worker);
      const used = answer(
        worker,
        `use a right ${forgery ?? ""}`,
        await authorizeCapabilityUse({
          db,
          accountAccess:
            scope?.accountAccess ??
            createOrganisationAccess(
              { DB: db },
              shop.organisationId,
              db,
              turn.fence,
            ),
          organisationId: shop.organisationId,
          authority,
          userAuthority: turn.userAuthority,
          action: turn.action,
          authorityPartition: partition,
          request: { capabilities: requested },
        }),
        {
          ...liveReasons(worker, asked, turn, fenceToken),
          authority_partition_invalid: () =>
            forgery === "other_shop" ||
            forgery === "other_key" ||
            forgery === "other_person" ||
            forgery === "unsealed_right",
          organisation_policy_superseded: () =>
            forgery === "added_right" ||
            forgery === "other_policy" ||
            asked.ever((rows) => rows.policy?.version !== policy.version) ||
            requested.some(({ capabilityId }) => !allows(policy, capabilityId)),
          selected_grants_superseded: () =>
            forgery === "added_right" ||
            forgery === "raised_role" ||
            asked.ever((rows) => marksOf(grantsOf(rows, authority)) !== marks),
          capability_not_granted: () =>
            requested.some((target) => !isOneOf(rights, target)),
        },
      );
      if (used === undefined) {
        ledger.count(forgery === undefined ? "use refused" : "forgery refused");
        return true;
      }
      hold(
        forgery === undefined || forgery === "raised_role",
        "forged_right_is_refused",
        () => ({ name, forgery, requested }),
      );
      holdLive(worker, asked, turn, fenceToken);
      hold(
        asked.ever((rows) => rows.policy?.version === policy.version) &&
          asked.ever((rows) => marksOf(grantsOf(rows, authority)) === marks) &&
          requested.every((target) => isOneOf(rights, target)) &&
          used.claims.length === requested.length,
        "right_is_held",
        () => ({ name, authority, requested, rights }),
      );
      ledger.count("right used");
      return true;
    },
  );
}

async function forgeRight(worker: Worker, turn: Turn): Promise<void> {
  const { random, world, shop } = worker;
  const wanted = anyRight(worker);
  const isNew = !isOneOf(turn.rights, wanted);
  const forgery = random.pick(
    isNew
      ? FORGERIES
      : FORGERIES.filter(
          (kind) => !["added_right", "unsealed_right"].includes(kind),
        ),
  );
  const { partition, authority } = turn;
  const capabilityKeys = [
    ...new Set([...partition.capabilityKeys, encodeCapabilityKey(wanted)]),
  ].sort((left, right) => left.localeCompare(right));
  switch (forgery) {
    case "other_shop": {
      const other = world.shops.find(({ name }) => name !== shop.name) ?? shop;
      await authorize(
        { ...worker, shop: other },
        {
          ...turn,
          authority: random.chance(0.5)
            ? authority
            : ({
                ...authority,
                organisationId: other.organisationId,
              } as RequestAuthority),
        },
        turn.definitions.length > 0 ? turn.definitions.slice(0, 1) : [wanted],
        forgery,
      );
      return;
    }
    case "added_right":
      await authorize(
        worker,
        { ...turn, partition: await sealed({ ...partition, capabilityKeys }) },
        [wanted],
        forgery,
      );
      return;
    case "unsealed_right":
      await authorize(
        worker,
        { ...turn, partition: { ...partition, capabilityKeys } },
        [wanted],
        forgery,
      );
      return;
    case "other_policy":
      await authorize(
        worker,
        {
          ...turn,
          partition: await sealed({
            ...partition,
            policyVersion: `policy_${turn.policy.version + 1_000}`,
          }),
        },
        turn.definitions.length > 0 ? turn.definitions.slice(0, 1) : [wanted],
        forgery,
      );
      return;
    case "other_key": {
      const key: Record<string, unknown> = { ...partition.key };
      const field = random.pick(Object.keys(key).slice(2));
      key[field] =
        typeof key[field] === "number" ? key[field] + 1 : `${key[field]}x`;
      await authorize(
        worker,
        {
          ...turn,
          partition: await sealed({
            ...partition,
            key: key as AuthorityPartition["key"],
          }),
        },
        turn.definitions.length > 0 ? turn.definitions.slice(0, 1) : [wanted],
        forgery,
      );
      return;
    }
    case "other_person": {
      const borrowed = borrowedBy(worker, authority);
      if (borrowed !== null)
        await authorize(
          worker,
          { ...turn, authority: borrowed },
          turn.definitions.length > 0 ? turn.definitions.slice(0, 1) : [wanted],
          forgery,
        );
      return;
    }
    case "raised_role": {
      if (!("role" in authority) || authority.role === "owner") return;
      const raised = { ...authority, role: "owner" } as RequestAuthority;
      await authorize(
        worker,
        {
          ...turn,
          authority: raised,
          partition: await sealed({
            ...partition,
            key: {
              ...partition.key,
              role: "owner",
            } as AuthorityPartition["key"],
          }),
        },
        turn.definitions.length > 0 ? turn.definitions.slice(0, 1) : [wanted],
        forgery,
      );
    }
  }
}

function borrowedBy(
  { random, ledger, shop }: Worker,
  authority: RequestAuthority,
): RequestAuthority | null {
  if (authority.kind === "shared_conversation")
    return {
      ...authority,
      conversationId: random.pick(
        CONVERSATIONS.filter((id) => id !== authority.conversationId),
      ) as never,
    };
  if (!("requesterPersonId" in authority)) return null;
  const [other] = ledger
    .now(shop)
    .members.filter(
      ({ isActive, role, personId }) =>
        isActive &&
        role === authority.role &&
        personId !== authority.requesterPersonId,
    );
  return other === undefined
    ? null
    : ({
        ...authority,
        requesterPersonId: other.personId,
        ...("userId" in authority ? { userId: other.userId } : {}),
      } as RequestAuthority);
}

async function sealed({
  key,
  selectedGrantSetDigest,
  capabilityKeys,
  policyVersion,
}: AuthorityPartition): Promise<AuthorityPartition> {
  const content = {
    key,
    selectedGrantSetDigest,
    capabilityKeys,
    policyVersion,
  };
  return {
    digest: (await sha256Hex(
      JSON.stringify(content),
    )) as AuthorityPartition["digest"],
    ...content,
  };
}

async function readSource(worker: Worker, turn: Turn): Promise<void> {
  const { random } = worker;
  await random.pick([labelIngress, labelResource, labelResource, listRights])(
    worker,
    turn,
  );
}

async function listRights(worker: Worker, turn: Turn): Promise<void> {
  const { shop, ledger } = worker;
  const { authority } = turn;
  await ask(worker, "list the rights", async (db) => {
    const listing = watch(worker);
    const listed = answer(
      worker,
      "list the rights",
      await currentGrantedCapabilityIds({
        db,
        organisationId: shop.organisationId,
        requestAuthority: authority,
      }),
      {
        organisation_policy_unavailable: () =>
          listing.isDisturbed() || listing.ever(hasNoPolicy),
        access_grants_unavailable: listing.isDisturbed,
      },
    );
    if (listed === undefined) return true;
    const ids = [...listed].sort().join();
    const rows = listing.rows();
    hold(
      rows.some(({ policy }) =>
        rows.some(
          (held) =>
            [
              ...new Set(
                grantsOf(held, authority)
                  .map(({ target }) => target)
                  .filter(
                    ({ kind, capabilityId }) =>
                      !kind.startsWith("commerce") &&
                      allows(policy, capabilityId),
                  )
                  .map(({ capabilityId }) => capabilityId),
              ),
            ]
              .sort()
              .join() === ids,
        ),
      ),
      "right_is_held",
      () => ({ authority, ids }),
    );
    ledger.count("rights listed");
    return true;
  });
}

async function labelIngress(worker: Worker, turn: Turn): Promise<void> {
  const { authority } = turn;
  await ask(worker, "label the words of the asker", async (db) => {
    const labelling = watch(worker);
    const label = answer(
      worker,
      "label the words",
      await createCurrentSourceFlowLabel({ kind: "ingress", db, authority }),
      {
        source_subject_inactive: () =>
          labelling.ever((rows) => !isLive(rows, authority)),
        source_policy_unavailable: labelling.isDisturbed,
      },
    );
    if (label === undefined) return true;
    const readers = label.policies.map((each) => each.readers);
    const isPublic =
      authority.kind === "shared_conversation" &&
      authority.conversationId === PUBLIC_CONVERSATION;
    hold(
      labelling.ever((rows) => isLive(rows, authority)) &&
        canonicalJson(readers) === canonicalJson([[readerOf(authority)]]) &&
        label.policies.every(
          ({ level }) => level === (isPublic ? "internal" : undefined),
        ),
      "label_names_the_readers",
      () => ({ authority, policies: label.policies }),
    );
    worker.ledger.count("words labelled");
    return true;
  });
}

function readerOf(authority: RequestAuthority) {
  switch (authority.kind) {
    case "direct_conversation":
    case "control":
      return { kind: "person", personId: authority.requesterPersonId };
    case "shared_conversation":
      return {
        kind: "conversation",
        integrationAccountId: authority.integrationAccountId,
        conversationId: authority.conversationId,
      };
    case "workflow":
      return {
        kind: "workflow",
        workflowKind: "cue_subscription",
        workflowId: authority.workflowId,
        workflowRevision: authority.workflowRevision,
      };
    default:
      throw new Error(`No simulated ${authority.kind}`);
  }
}

async function labelResource(worker: Worker, _turn: Turn): Promise<void> {
  const { random, shop, ledger } = worker;
  const rows = ledger.now(shop);
  const { grants: every } = rows;
  const grants = every.filter(
    ({ target }) =>
      target.kind === "provider_resource" ||
      target.kind === "file_resource" ||
      target.capabilityId === CAPABILITY_KEYS.integrationDiscoveryRead,
  );
  if (grants.length === 0) return;
  const kind = random.pick([
    ...new Set(grants.map(({ target }) => target.kind)),
  ]);
  const ofKind = grants.filter(({ target }) => target.kind === kind);
  const ended = grants.filter(
    ({ isActive, subject }) => isActive && !isCurrentSubject(rows, subject),
  );
  const stopped = grants.filter(
    ({ isActive, target }) =>
      isActive &&
      "integrationAccountId" in target &&
      rows.accounts.get(target.integrationAccountId)?.isActive !== true,
  );
  const first = random.pick(
    random.pick(
      [ofKind, ended, stopped, stopped].filter(({ length }) => length > 0),
    ),
  );
  const same = grants.filter(({ target }) =>
    isSameSource(target, first.target),
  );
  const chosen = random.chance(0.6)
    ? [first]
    : random.chance(0.8)
      ? same
      : [first, random.pick(every.filter((grant) => grant !== first))];
  const grantIds = chosen.map(({ grantId }) => grantId);
  const isObserved =
    first.target.kind !== "platform_capability" && random.chance(0.4);
  const { capabilityId } = first.target;
  const scope =
    integrationResourceScopeForGrant({ target: first.target } as never) ?? "";
  const account =
    "integrationAccountId" in first.target
      ? first.target.integrationAccountId
      : null;
  await ask(worker, `label ${scope}`, async (db) => {
    const labelling = watch(worker);
    const source = {
      organisationId: shop.organisationId,
      integrationAccountId: account ?? "",
      resourceScope: scope,
    };
    const grantsIn = (rows: ShopRows) =>
      isObserved
        ? rows.grants.filter(
            ({ isActive, target }) =>
              isActive && isSameSource(target, first.target),
          )
        : rows.grants.filter(({ grantId }) => grantIds.includes(grantId));
    const isReadable = ({ isActive, target }: Grant) =>
      isActive && isSameSource(target, first.target);
    const isUsable = ({ accounts }: ShopRows) =>
      account === null || accounts.get(account)?.isActive === true;
    const label = answer(
      worker,
      `label ${capabilityId} ${scope}`,
      await (isObserved
        ? createCurrentObservedSourceFlowLabel(db, {
            kind: "integration_resource",
            ...source,
          })
        : createCurrentSourceFlowLabel(
            account === null
              ? {
                  kind: "integration_metadata",
                  db,
                  grantIds,
                  organisationId: shop.organisationId,
                }
              : {
                  kind: "integration_resource",
                  db,
                  ...source,
                  capabilityId,
                  grantIds,
                },
          )),
      {
        source_resource_inactive: () =>
          labelling.ever((rows) => !isUsable(rows)),
        source_capability_disabled: () =>
          labelling.ever(({ policy }) => !allows(policy, capabilityId)),
        source_grant_unavailable: () =>
          labelling.ever(
            (rows) =>
              grantsIn(rows).length === 0 || !grantsIn(rows).every(isReadable),
          ),
        source_subject_inactive: () =>
          labelling.ever((rows) =>
            grantsIn(rows).some(
              ({ subject }) => !isCurrentSubject(rows, subject),
            ),
          ),
        source_policy_unavailable: () =>
          labelling.isDisturbed() || labelling.ever(hasNoPolicy),
      },
    );
    if (label === undefined) return true;
    const namesOf = (readers: readonly unknown[]) =>
      [...new Set(readers.map(canonicalJson))].sort().join();
    const [policy] = label.policies;
    hold(
      policy !== undefined &&
        label.policies.length === 1 &&
        canonicalJson(policy.owner) ===
          canonicalJson(
            account === null
              ? { kind: "organisation", organisationId: shop.organisationId }
              : { kind: "integration_resource", ...source },
          ) &&
        label.writer ===
          (capabilityId === CAPABILITY_KEYS.emailMailboxRead
            ? "outside"
            : undefined) &&
        labelling.ever(isUsable) &&
        labelling.ever((rows) => allows(rows.policy, capabilityId)) &&
        labelling.ever(
          (rows) =>
            grantsIn(rows).every(isReadable) &&
            namesOf(grantsIn(rows).map(({ subject }) => subject)) ===
              namesOf(policy.readers),
        ) &&
        labelling.ever((rows) =>
          grantsIn(rows).every(
            ({ subject }) =>
              !namesOf(policy.readers).includes(canonicalJson(subject)) ||
              labelling.ever((later) => isCurrentSubject(later, subject)),
          ),
        ),
      "label_names_the_readers",
      () => ({ shop: shop.name, grantIds, scope, policies: label.policies }),
    );
    ledger.count("source labelled");
    return true;
  });
}

function isSameSource(left: Grant["target"], right: Grant["target"]): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

export async function keepSessions(worker: Worker): Promise<void> {
  const { random, world } = worker;
  for (let round = 0; round < 6; round += 1) {
    await pause(worker, 10 * HOUR);
    const { userId } = random.pick(PEOPLE);
    const issued = await ask(worker, `sign in ${userId}`, (db) =>
      issueControlSession({
        db,
        userId,
        now: world.simulation.nowMs(),
        ttlMs: random.pick([30 * MINUTE, 3 * HOUR, 12 * HOUR]),
      }),
    );
    if (issued === undefined) continue;
    const { session } = issued;
    await pause(worker, 6 * HOUR);
    if (random.chance(0.5))
      await ask(worker, `renew ${session.controlSessionId}`, async (db) => {
        const renewing = watch(worker);
        const expiresAt = world.simulation.nowMs() + 6 * HOUR;
        const renewed = await renewControlSession({ db, session, expiresAt });
        hold(
          renewed === null ||
            renewing
              .sessions(session.controlSessionId)
              .some((state) => state?.isRevoked === false),
          "right_is_held",
          () => `${session.controlSessionId} lives again`,
        );
        return true;
      });
    if (random.chance(0.5)) {
      await pause(worker, 2 * HOUR);
      await ask(worker, `sign out ${session.controlSessionId}`, async (db) => {
        await revokeControlSession({
          db,
          session,
          now: world.simulation.nowMs(),
        });
        return true;
      });
    }
  }
}
