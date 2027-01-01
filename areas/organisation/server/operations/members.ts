import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { versionedOperationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import { signalChat } from "@kiji-kinetics/conversation/chat/signals";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefusal,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf } from "@kiji-kinetics/operations/read";
import {
  changeOrganisationServiceRole,
  listOrganisationMembers,
  revokeOrganisationMembership,
  type ControlRole,
  type OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { assertNever } from "@kiji-kinetics/std";
import { Type } from "typebox";

const PERSON_ID = Type.String({ pattern: "^person_[A-Za-z0-9_-]{1,120}$" });
const ROLE = oneOf(["owner", "admin", "operator", "viewer"] as const);

export const ROLE_WORDS: Readonly<Record<ControlRole, Words>> = {
  owner: { en: "Owner", ja: "オーナー" },
  admin: { en: "Admin", ja: "管理者" },
  operator: { en: "Operator", ja: "オペレーター" },
  viewer: { en: "Viewer", ja: "閲覧者" },
};

const LABELS = {
  person: { en: "Person", ja: "メンバー" },
  role: { en: "Role", ja: "役割" },
  access: { en: "Access to the shop", ja: "店舗へのアクセス" },
} as const satisfies Readonly<Record<string, Words>>;

const NO_ACCESS: Words = { en: "None", ja: "なし" };

const REFUSALS = {
  member_not_found: {
    status: 404,
    words: {
      en: "This person is not a member now. Nothing changed.",
      ja: "この人は現在メンバーではありません。変更していません。",
    },
    agent: "Call members_read and use a personId from its list.",
  },
  last_owner: {
    status: 409,
    words: {
      en: "The shop needs one owner. Make another person the owner first. Nothing changed.",
      ja: "オーナーは1人以上必要です。先に別の人をオーナーにしてください。変更していません。",
    },
  },
  owner_only: {
    status: 409,
    words: {
      en: "Only an owner can change an owner or make a person the owner. Nothing changed.",
      ja: "オーナーの変更と追加は、オーナーだけができます。変更していません。",
    },
  },
  shop_state: {
    status: 409,
    words: {
      en: "The shop is archived, or its start is not finished. Nothing changed.",
      ja: "店舗がアーカイブ済み、または開始処理中です。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

const MEMBER_STEP = {
  refusals: REFUSALS,
  subject: ({ personId }: Readonly<{ personId: string }>) => ({
    type: "member",
    id: personId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.organisationMemberManage,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "organisation:members",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 4,
  repeat: "value",
  readBack: "members_read",
} as const;

type StepContext = OperationCardContext<Env>;

async function readMembers({
  scope,
}: Pick<StepContext, "scope">): Promise<readonly OrganisationMember[]> {
  return listOrganisationMembers({
    db: scope.database,
    organisationId: scope.organisationId,
  });
}

function stopFor(
  { actor }: Pick<StepContext, "actor">,
  members: readonly OrganisationMember[],
  member: OrganisationMember,
  next: ControlRole | null,
): Refusal | null {
  const touchesOwner = member.role === "owner" || next === "owner";
  if (touchesOwner && actor.kind === "person" && actor.member.role !== "owner")
    return "owner_only";
  const owners = members.filter(({ role }) => role === "owner");
  return member.role === "owner" && next !== "owner" && owners.length === 1
    ? "last_owner"
    : null;
}

type MembershipError = Extract<
  | Awaited<ReturnType<typeof changeOrganisationServiceRole>>
  | Awaited<ReturnType<typeof revokeOrganisationMembership>>,
  { ok: false }
>["error"];

function notChanged(
  error: MembershipError,
): Exclude<OperationRun<never, Refusal>, { kind: "done" }> {
  switch (error.code) {
    case "organisation_membership_not_found":
      return refused("member_not_found");
    case "organisation_final_owner_required":
      return refused("last_owner");
    case "organisation_owner_required":
      return refused("owner_only");
    case "organisation_lifecycle_conflict":
      return refused("shop_state");
    case "configuration_version_conflict":
      return { kind: "unavailable" };
    default:
      return assertNever(error);
  }
}

type RoleSet = Readonly<{
  personId: string;
  role: ControlRole;
  before: ControlRole;
}>;

export const memberRoleSet = defineOperation({
  id: "member.role_set",
  title: { en: "Change the role of a member", ja: "メンバーの役割を変更" },
  description:
    "Change the role of one member of the shop: owner, admin, operator or viewer. Give personId from members_read and the new role. An owner or an admin changes settings, people and access, an operator does the daily work, and a viewer only reads. Only an owner can change an owner or make a person the owner. To invite a person who is not a member, use member_invite.",
  words: {
    en: "make them an admin, promote, demote, give more rights, change role, change permissions of a colleague, set as operator, transfer ownership",
    ja: "管理者にする、昇格、降格、権限を変える、役割を変える、オペレーターにする、オーナーを引き継ぐ",
  },
  ...MEMBER_STEP,
  input: Type.Object(
    { personId: PERSON_ID, role: ROLE },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { personId: PERSON_ID, role: ROLE, before: ROLE },
    { additionalProperties: false },
  ),
  undo: {
    kind: "operation",
    id: "member.role_set",
    input: ({ personId }, { before }) => ({ personId, role: before }),
  },
  card: async (
    context: StepContext,
    { personId, role },
  ): Promise<OperationCard<Refusal, RoleSet>> => {
    const members = await readMembers(context);
    const member = members.find((each) => each.personId === personId);
    if (member === undefined) return refused("member_not_found");
    const facts = [
      {
        label: LABELS.person,
        before: null,
        after: member.displayName,
        written: true,
      },
      {
        label: LABELS.role,
        before: ROLE_WORDS[member.role],
        after: ROLE_WORDS[role],
      },
    ] as const;
    if (member.role === role)
      return {
        kind: "unchanged",
        facts,
        outcome: { personId, role, before: role },
      };
    const stop = stopFor(context, members, member, role);
    return stop === null ? { kind: "card", facts } : refused(stop);
  },
  say: {
    en: ({ role, before }) =>
      role === before
        ? `The role was ${ROLE_WORDS[role].en} already.`
        : `The role is ${ROLE_WORDS[role].en} now.`,
    ja: ({ role, before }) =>
      role === before
        ? `役割はすでに${ROLE_WORDS[role].ja}です。`
        : `役割を${ROLE_WORDS[role].ja}に変更しました。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<RoleSet, Refusal>> => {
    const { scope, actor, now } = context;
    const { personId, role } = input;
    const member = (await readMembers(context)).find(
      (each) => each.personId === personId,
    );
    if (member === undefined) return refused("member_not_found");
    const changed = await changeOrganisationServiceRole({
      db: scope.database,
      organisationId: scope.organisationId,
      targetUserId: member.userId,
      nextRole: role,
      changedByUserId: actor.member.userId,
      mutation: await versionedOperationMutation(
        context,
        "member.role_set",
        input,
      ),
      now,
    });
    if (!changed.ok) return notChanged(changed.error);
    signalChat(scope, { kind: "organisation" });
    return {
      kind: "done",
      outcome: { personId, role, before: member.role },
    };
  },
});

type Removed = Readonly<{ personId: string }>;

export const memberRemove = defineOperation({
  id: "member.remove",
  title: { en: "Remove a member", ja: "メンバーを削除" },
  description:
    "Take the access of one member to the shop away. Give personId from members_read. The person can open no page and no chat of the shop after that, and their name stays on the work that they did. Only an owner can remove an owner. A new invitation lets the person in again.",
  words: {
    en: "remove a person, take access away, they left the job, fire, delete a member, offboard a colleague",
    ja: "メンバーを外す、アクセスを止める、退職した人、削除する",
  },
  ...MEMBER_STEP,
  input: Type.Object({ personId: PERSON_ID }, { additionalProperties: false }),
  outcome: Type.Object(
    { personId: PERSON_ID },
    { additionalProperties: false },
  ),
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    { personId },
  ): Promise<OperationCard<Refusal>> => {
    const members = await readMembers(context);
    const member = members.find((each) => each.personId === personId);
    if (member === undefined) return refused("member_not_found");
    const stop = stopFor(context, members, member, null);
    return stop === null
      ? {
          kind: "card",
          facts: [
            {
              label: LABELS.person,
              before: null,
              after: member.displayName,
              written: true,
            },
            {
              label: LABELS.access,
              before: ROLE_WORDS[member.role],
              after: NO_ACCESS,
            },
          ],
        }
      : refused(stop);
  },
  say: {
    en: () => "The person has no access to the shop now.",
    ja: () => "このメンバーのアクセスを停止しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Removed, Refusal>> => {
    const { scope, actor, now } = context;
    const { personId } = input;
    const member = (await readMembers(context)).find(
      (each) => each.personId === personId,
    );
    if (member === undefined) return refused("member_not_found");
    const revoked = await revokeOrganisationMembership({
      execution: scope,
      organisationId: scope.organisationId,
      targetUserId: member.userId,
      revokedByUserId: actor.member.userId,
      mutation: await versionedOperationMutation(
        context,
        "member.remove",
        input,
      ),
      now,
    });
    if (!revoked.ok) return notChanged(revoked.error);
    signalChat(scope, { kind: "organisation" });
    return { kind: "done", outcome: { personId } };
  },
});
