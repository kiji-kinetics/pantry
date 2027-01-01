import {
  changedSteps,
  planAccessDefaults,
  settleAccessDefaults,
  type AccessDefaultsPlan,
  type AccessPlan,
} from "@kiji-kinetics/authority/access-control/access-changes";
import {
  applyAccessRequests,
  planAccessRequests,
  type AccessChangeResult,
} from "@kiji-kinetics/authority/access-control/access-requests";
import { readAccessControlView } from "@kiji-kinetics/authority/access-control/read-model";
import type { AccessControlView } from "@kiji-kinetics/authority/access-control/view";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { readCurrentOrganisationPolicySnapshot } from "@kiji-kinetics/authority/policy-snapshot";
import { publishOrganisationPolicy } from "@kiji-kinetics/authority/publish-policy";
import { operationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import type { CapabilityMode } from "@kiji-kinetics/contracts";
import {
  ACCESS_CHANGE_MAXIMUM,
  accessChangeSchema,
} from "@kiji-kinetics/control-api/portal/access-changes";
import { ACCESS_TEXTS } from "@kiji-kinetics/control-api/texts/access";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { CODE_WORD, oneOf } from "@kiji-kinetics/operations/read";
import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";

type StepContext = OperationCardContext<Env>;

const MODE = oneOf(["enabled", "approval_required", "disabled"] as const);
const GRANT = Type.Object(
  { grantId: CODE_WORD, capabilityId: CODE_WORD },
  { additionalProperties: false },
);

const MODE_NAMES: Readonly<Record<CapabilityMode, Words>> = {
  enabled: { en: "Allowed", ja: "許可" },
  approval_required: { en: "Ask first", ja: "事前に確認" },
  disabled: { en: "Off", ja: "オフ" },
};

const MODE_EFFECTS: Readonly<Record<CapabilityMode, Words>> = {
  enabled: {
    en: "Allowed: each holder can use it",
    ja: "許可：権限を持つ対象が使えます",
  },
  approval_required: {
    en: "Ask first: a person allows each use",
    ja: "事前に確認：使うたびに人が許可します",
  },
  disabled: { en: "Off: nobody can use it", ja: "オフ：だれも使えません" },
};

const ROLE_HOLDERS: Readonly<Record<ControlRole, Words>> = {
  owner: { en: "Owners", ja: "オーナー" },
  admin: { en: "Admins", ja: "管理者" },
  operator: { en: "Operators", ja: "オペレーター" },
  viewer: { en: "Viewers", ja: "閲覧者" },
};

const ONE_HOLDER: Words = { en: "The holder below", ja: "下記の対象" };

const LABELS = {
  holder: { en: "Holder", ja: "対象" },
  place: { en: "Where", ja: "場所" },
  more: { en: "More permissions", ja: "その他の権限" },
} as const satisfies Readonly<Record<string, Words>>;

const PERMISSION_ENDS: Words = {
  en: "No longer holds it",
  ja: "この権限を失います",
};

const REFUSALS = {
  permission_not_found: {
    status: 404,
    words: {
      en: "Pantry has no such permission. Nothing changed.",
      ja: "この権限はありません。変更していません。",
    },
    agent: "Call access_read and use a capabilityId from its list.",
  },
  permission_repeated: {
    status: 422,
    words: {
      en: "The list changes one permission two times. Nothing changed.",
      ja: "同じ権限が2回含まれています。変更していません。",
    },
  },
  access_mode_unsupported: {
    status: 422,
    words: {
      en: "This permission cannot have this mode. Nothing changed.",
      ja: "この権限ではこのモードを選べません。変更していません。",
    },
  },
  access_policy_not_found: {
    status: 409,
    words: {
      en: "This permission is new for the shop. Apply the defaults of the access first. Nothing changed.",
      ja: "この権限はまだ店舗に設定されていません。先にアクセスの初期設定を適用してください。変更していません。",
    },
    agent: "Offer access_defaults_apply.",
  },
  access_grant_not_found: {
    status: 404,
    words: {
      en: "This access does not exist now. Nothing changed.",
      ja: "このアクセスは現在ありません。変更していません。",
    },
    agent: "Call access_read with a search and use a grantId from its holders.",
  },
  access_holder_unavailable: {
    status: 409,
    words: {
      en: "This person, role or chat is not available now. Nothing changed.",
      ja: "この人、役割、またはチャットは現在使えません。変更していません。",
    },
    agent:
      "Call members_read and use a personId from its list, or give a role.",
  },
  access_target_invalid: {
    status: 422,
    words: {
      en: "This permission does not fit this place. Nothing changed.",
      ja: "この権限はこの場所には使えません。変更していません。",
    },
    agent:
      "A permission for an account, a file or a commerce record needs its target. Ask the person to choose it on the Access page.",
  },
  access_target_unavailable: {
    status: 409,
    words: {
      en: "The account or record of this permission is not available now. Nothing changed.",
      ja: "この権限のアカウントまたは記録は現在使えません。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

const ACCESS_STEP = {
  authority: {
    capability: CAPABILITY_KEYS.organisationAccessManage,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "organisation:access",
    reaches: "organisation",
    readers: "every_member",
  },
  repeat: "value",
} as const;

function capabilityName(capabilityId: string): Words {
  const en =
    CAPABILITY_CATALOGUE.find((each) => each.capabilityId === capabilityId)
      ?.label ?? capabilityId;
  return { en, ja: CAPABILITY_TEXTS.in("ja", en) };
}

function holderEffect(holder: Words, mode: CapabilityMode): Words {
  switch (mode) {
    case "enabled":
      return { en: `${holder.en} can use it`, ja: `${holder.ja}が使えます` };
    case "approval_required":
      return {
        en: `${holder.en} can use it, and a person allows each use`,
        ja: `${holder.ja}が使えます。使うたびに人が許可します`,
      };
    case "disabled":
      return {
        en: `${holder.en} can use it only after the permission is turned on`,
        ja: `権限をオンにすると、${holder.ja}が使えます`,
      };
  }
}

function isRefusal(error: string): error is Refusal {
  return Object.hasOwn(REFUSALS, error);
}

async function policyIsCurrent(
  { scope }: StepContext,
  { modes }: AccessPlan,
): Promise<boolean> {
  if (modes.length === 0) return true;
  const snapshot = await readCurrentOrganisationPolicySnapshot(
    scope.database,
    scope.organisationId,
  );
  return (
    snapshot.ok &&
    modes.every(({ policy }) => policy.changedAt <= snapshot.value.createdAt)
  );
}

function plannedGrant(
  { organisationId }: StepContext["scope"],
  { subject, target }: AccessPlan["grants"][number],
  index: number,
  now: number,
): AccessGrant {
  return {
    organisationId,
    grantId: `planned_${String(index)}`,
    subject,
    target,
    provenance: {
      kind: "operator",
      userId: "planned",
      mutationReceiptId: "planned",
    },
    lifecycle: { kind: "active", revision: 1, activatedAt: now },
  };
}

function placeFacts(
  { subject, resource }: AccessControlView["grants"]["items"][number],
  { target }: Pick<AccessGrant, "target">,
): readonly OperationFact[] {
  const written = (label: Words, after: string): OperationFact => ({
    label,
    before: null,
    after,
    written: true,
  });
  const detail =
    target.kind === "file_resource"
      ? target.scope.name
      : target.kind !== "commerce_read"
        ? null
        : target.scope.kind === "commerce_list"
          ? target.scope.listId
          : target.scope.kind === "entity_type"
            ? target.scope.entityTypeId.typeId
            : null;
  return [
    ...(subject.kind === "organisation_role"
      ? []
      : [written(LABELS.holder, subject.label)]),
    ...(resource.kind === "platform"
      ? []
      : [
          written(
            LABELS.place,
            detail === null
              ? resource.label
              : `${resource.label} · ${detail.replaceAll("_", " ")}`,
          ),
        ]),
  ];
}

async function factsOf(
  context: StepContext,
  plan: AccessPlan,
): Promise<readonly OperationFact[] | null> {
  const { scope, now } = context;
  const planned = plan.grants.map((step, index) =>
    plannedGrant(scope, step, index, now),
  );
  const ended = new Set(plan.revocations.map(({ grantId }) => grantId));
  const view =
    planned.length + ended.size === 0
      ? null
      : await readAccessControlView({
          db: scope.database,
          organisationId: scope.organisationId,
          requesterRole: "viewer",
          grantOffset: 0,
          sourcePolicyOffset: 0,
          includeGrant: ({ grantId }) => ended.has(grantId),
          plannedGrants: planned,
        });
  if (view !== null && !view.ok) return null;
  const modes = new Map<string, CapabilityMode>([
    ...plan.policies.map(
      ({ capabilityId, mode }) => [capabilityId, mode] as const,
    ),
    ...plan.modes.map(
      ({ capabilityId, mode }) => [capabilityId, mode] as const,
    ),
  ]);
  const grantFacts = (
    grant: AccessGrant,
    words: (holder: Words) => Pick<OperationFact, "before" | "after">,
  ): readonly OperationFact[] => {
    const shown = view?.value.grants.items.find(
      ({ grantId }) => grantId === grant.grantId,
    );
    if (shown === undefined) throw new Error("A planned access has no view");
    const { kind, label } = shown.subject;
    const holder =
      kind === "organisation_role"
        ? { en: label, ja: ACCESS_TEXTS.in("ja", label) }
        : ONE_HOLDER;
    return [
      { label: capabilityName(grant.target.capabilityId), ...words(holder) },
      ...placeFacts(shown, grant),
    ];
  };
  return [
    ...plan.modes.map(({ capabilityId, policy, mode }) => ({
      label: capabilityName(capabilityId),
      before: policy.mode === mode ? null : MODE_NAMES[policy.mode],
      after: MODE_EFFECTS[mode],
    })),
    ...planned.flatMap((grant) =>
      grantFacts(grant, (holder) => ({
        before: null,
        after: holderEffect(
          holder,
          modes.get(grant.target.capabilityId) ?? "disabled",
        ),
      })),
    ),
    ...plan.revocations.flatMap((grant) =>
      grantFacts(grant, (holder) => ({
        before: holder,
        after: PERMISSION_ENDS,
      })),
    ),
  ];
}

function countWords({ modes, grants, revoked }: AccessChangeResult): Words {
  const count = modes.length + grants.length + revoked.length;
  const [mode] = modes;
  if (count === 1 && mode !== undefined) {
    const name = capabilityName(mode.capabilityId);
    return {
      en: `${name.en}: ${MODE_NAMES[mode.mode].en}.`,
      ja: `${name.ja}：${MODE_NAMES[mode.mode].ja}。`,
    };
  }
  return {
    en: `${String(count)} ${count === 1 ? "change" : "changes"} of the access applied.`,
    ja: `アクセスを${String(count)}件変更しました。`,
  };
}

const NOTHING_CHANGED: Words = {
  en: "The access was like this already.",
  ja: "アクセスはすでにこの設定です。",
};

export const accessChange = defineOperation({
  id: "access.change",
  title: { en: "Change the access", ja: "アクセスを変更" },
  description:
    "Change who may do what, in one list that a person allows with one sign-in. A mode change sets one permission for the shop: enabled, approval_required (a person allows each use) or disabled. A grant gives one permission to a role or to one person, and a revoke ends one grant. Put each change that the person wants into one call. capabilityId and grantId come from access_read, and personId from members_read. Leave target out for a permission of the shop itself. For a role with a permission that is off, send the grant and the mode together. Give only the permissions that the person asked for, and never more rights to yourself without a request.",
  words: {
    en: "give access, allow staff to do this, turn a permission on or off, let the agent do it, take a right away, let operators change the menu, ask me first, stop the agent from sending",
    ja: "権限を付与する、権限を外す、スタッフに許可する、エージェントに許可する、権限をオンにする、権限をオフにする、事前に確認する設定にする",
  },
  ...ACCESS_STEP,
  refusals: REFUSALS,
  level: 4,
  readBack: "access_read",
  input: Type.Object(
    {
      changes: Type.Array(accessChangeSchema, {
        minItems: 1,
        maxItems: ACCESS_CHANGE_MAXIMUM,
      }),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      changed: Type.Boolean(),
      modes: Type.Array(
        Type.Object(
          { capabilityId: CODE_WORD, mode: MODE, before: MODE },
          { additionalProperties: false },
        ),
      ),
      grants: Type.Array(GRANT),
      revoked: Type.Array(GRANT),
    },
    { additionalProperties: false },
  ),
  check: ({ changes }) => {
    const modes = changes.flatMap((change) =>
      change.kind === "mode" ? [change.capabilityId] : [],
    );
    return new Set(modes).size === modes.length ? null : "permission_repeated";
  },
  subject: () => ({ type: "access", id: null }),
  undo: {
    kind: "operation",
    id: "access.change",
    input: (_, { changed, modes, grants, revoked }) =>
      changed && revoked.length === 0
        ? {
            changes: [
              ...modes.map(({ capabilityId, before }) => ({
                kind: "mode",
                capabilityId,
                mode: before,
              })),
              ...grants.map(({ grantId }) => ({ kind: "revoke", grantId })),
            ],
          }
        : null,
  },
  card: async (
    context: StepContext,
    { changes },
  ): Promise<OperationCard<Refusal, AccessChangeResult>> => {
    const planned = await planAccessRequests(
      context.env,
      context.scope,
      changes,
    );
    if (!planned.ok && isRefusal(planned.error)) return refused(planned.error);
    const facts = planned.ok ? await factsOf(context, planned.value) : null;
    if (!planned.ok || facts === null)
      throw new Error("The access cannot be read");
    const { modes, grants, revocations } = changedSteps(planned.value);
    return modes.length + grants.length + revocations.length === 0 &&
      (await policyIsCurrent(context, planned.value))
      ? {
          kind: "unchanged",
          facts,
          outcome: { changed: false, modes: [], grants: [], revoked: [] },
        }
      : { kind: "card", facts };
  },
  say: {
    en: (outcome) =>
      outcome.changed ? countWords(outcome).en : NOTHING_CHANGED.en,
    ja: (outcome) =>
      outcome.changed ? countWords(outcome).ja : NOTHING_CHANGED.ja,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<AccessChangeResult, Refusal>> => {
    const applied = await applyAccessRequests(
      context.env,
      context.scope,
      input.changes,
      await operationMutation(context, "access.change", input),
    );
    if (applied.ok) return { kind: "done", outcome: applied.value };
    return isRefusal(applied.error)
      ? refused(applied.error)
      : { kind: "unavailable" };
  },
});

const MAX_DEFAULT_FACTS = 40;

function defaultsFacts({
  modes,
  grants,
}: AccessDefaultsPlan): readonly OperationFact[] {
  const facts = [
    ...modes.map(({ capabilityId, mode }) => ({
      label: capabilityName(capabilityId),
      before: null,
      after: MODE_EFFECTS[mode],
    })),
    ...grants.map(({ role, capabilityId }) => ({
      label: capabilityName(capabilityId),
      before: null,
      after: holderEffect(ROLE_HOLDERS[role], "enabled"),
    })),
  ];
  const more = facts.length - MAX_DEFAULT_FACTS;
  return more <= 0
    ? facts
    : [
        ...facts.slice(0, MAX_DEFAULT_FACTS),
        { label: LABELS.more, before: null, after: String(more) },
      ];
}

type Applied = Readonly<{ added: number }>;

export const accessDefaultsApply = defineOperation({
  id: "access_defaults.apply",
  title: {
    en: "Apply the access defaults",
    ja: "アクセスの初期設定を適用",
  },
  description:
    "Add the permissions of the Kiji Pantry defaults that the shop does not have yet: the modes of new permissions and the starting access of each role. It changes no permission that a person set, and it does not bring back access that a person ended.",
  words: {
    en: "reset access, recommended permissions, a new permission is missing, standard access, set up the default rights",
    ja: "推奨の権限、初期の権限、新しい権限がない、標準のアクセス",
  },
  ...ACCESS_STEP,
  refusals: {},
  level: 4,
  readBack: "access_read",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: Type.Object(
    { added: Type.Integer({ minimum: 0 }) },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "access", id: null }),
  undo: { kind: "final" },
  card: async ({
    scope,
  }: StepContext): Promise<OperationCard<never, Applied>> => {
    const plan = await planAccessDefaults(scope);
    if (plan === null) throw new Error("The access cannot be read");
    const facts = defaultsFacts(plan);
    return facts.length === 0
      ? { kind: "unchanged", facts, outcome: { added: 0 } }
      : { kind: "card", facts };
  },
  say: {
    en: ({ added }) =>
      added === 0
        ? "The shop has the access defaults already."
        : "The access defaults are applied.",
    ja: ({ added }) =>
      added === 0
        ? "アクセスの初期設定はすでに適用されています。"
        : "アクセスの初期設定を適用しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Applied, never>> => {
    const { env, scope, now } = context;
    const plan = await planAccessDefaults(scope);
    if (plan === null) return { kind: "unavailable" };
    const settled = await settleAccessDefaults({
      scope,
      plan,
      mutation: await operationMutation(
        context,
        "access_defaults.apply",
        input,
      ),
    });
    return settled.ok &&
      (await publishOrganisationPolicy(env, scope, now)) !== null
      ? {
          kind: "done",
          outcome: { added: plan.modes.length + plan.grants.length },
        }
      : { kind: "unavailable" };
  },
});
