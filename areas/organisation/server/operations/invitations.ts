import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { operationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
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
import { ISO_TIME, isoTime, oneOf } from "@kiji-kinetics/operations/read";
import {
  listOrganisationMemberProfiles,
  parseOrganisationInvitationEmail,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  issueInvitation,
  listPendingInvitations,
  revokeInvitation,
  type InvitationRole,
  type PendingInvitation,
} from "@kiji-kinetics/tenancy/organisation-access/invitations";
import { Type } from "typebox";
import { ROLE_WORDS } from "./members";

const INVITATION_ID = Type.String({
  pattern: "^invitation_[A-Za-z0-9_-]{1,120}$",
});
const INVITED_ROLE = oneOf(["admin", "operator", "viewer"] as const);

const LABELS = {
  email: { en: "Google account", ja: "Google アカウント" },
  role: { en: "Role", ja: "役割" },
  invitation: { en: "Invitation", ja: "招待" },
} as const satisfies Readonly<Record<string, Words>>;

const OPEN: Words = {
  en: "Open for 7 days, for this account only",
  ja: "7日間有効。このアカウントだけが使えます",
};
const ENDED: Words = { en: "Ended", ja: "取り消し" };

const REFUSALS = {
  invitation_email: {
    status: 422,
    words: {
      en: "This is not an email address. Nothing changed.",
      ja: "メールアドレスの形式が正しくありません。変更していません。",
    },
  },
  already_member: {
    status: 409,
    words: {
      en: "This account is a member of the shop already. Nothing changed.",
      ja: "このアカウントはすでにメンバーです。変更していません。",
    },
    agent: "To change the role of this person, use member_role_set.",
  },
  other_role_open: {
    status: 409,
    words: {
      en: "This account has an open invitation with another role. Revoke it first. Nothing changed.",
      ja: "このアカウントには別の役割の招待があります。先にその招待を取り消してください。変更していません。",
    },
    agent:
      "Call members_read, then end the open invitation with invitation_revoke when the person agrees.",
  },
  invitation_not_found: {
    status: 404,
    words: {
      en: "This invitation is not open now. Nothing changed.",
      ja: "この招待は現在有効ではありません。変更していません。",
    },
    agent: "Call members_read and use an invitationId from its list.",
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;

const INVITATION_STEP = {
  refusals: REFUSALS,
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
  repeat: "value",
  readBack: "members_read",
} as const;

type Invited = Readonly<{
  invitationId: string;
  role: InvitationRole;
  endsAt: string;
  already: boolean;
}>;

function invited(invitation: PendingInvitation, already: boolean): Invited {
  return {
    invitationId: invitation.organisationInvitationId,
    role: invitation.role,
    endsAt: isoTime(invitation.expiresAt),
    already,
  };
}

function invitedEmail(email: string): string | null {
  const parsed = parseOrganisationInvitationEmail(email);
  return parsed.ok ? parsed.value.value : null;
}

export const memberInvite = defineOperation({
  id: "member.invite",
  title: { en: "Invite a person", ja: "メンバーを招待" },
  description:
    "Invite one person to the shop with a role: admin, operator or viewer. Give the email of their Google account and the role. An admin changes settings, people and access, an operator does the daily work, and a viewer only reads. The invitation is open for 7 days, and only this Google account can accept it. Pantry sends no email. To change the role of a member, use member_role_set.",
  words: {
    en: "invite a colleague, add a new employee, add a member, give a new person access, add staff to Pantry, onboard someone, send an invitation",
    ja: "招待する、スタッフを追加、メンバーを追加、新しい人にアクセスを渡す、入社した人を登録",
  },
  ...INVITATION_STEP,
  level: 4,
  input: Type.Object(
    {
      email: Type.String({ pattern: "^[^\\s@]{1,64}@[^\\s@]{1,255}$" }),
      role: INVITED_ROLE,
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      invitationId: INVITATION_ID,
      role: INVITED_ROLE,
      endsAt: ISO_TIME,
      already: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: ({ email }) =>
    invitedEmail(email) === null ? "invitation_email" : null,
  subject: (_, outcome) => ({
    type: "invitation",
    id: outcome?.invitationId ?? null,
  }),
  undo: { kind: "final" },
  next: "The invitation is ready, but the person does not have it yet: Pantry sends no email. An owner or an admin opens the Organisation settings, chooses New link at the invitation, and sends the link. You never see the link: do not ask for it and do not write one.",
  card: async (
    { env, scope, now }: OperationCardContext<Env>,
    { email: written, role },
  ): Promise<OperationCard<Refusal, Invited>> => {
    const email = invitedEmail(written);
    if (email === null) return refused("invitation_email");
    const [members, invitations] = await Promise.all([
      listOrganisationMemberProfiles({
        db: scope.database,
        identityDatabase: env.DB,
        organisationId: scope.organisationId,
      }),
      listPendingInvitations(scope, now),
    ]);
    if (members.some((member) => member.email.toLowerCase() === email))
      return refused("already_member");
    const facts = [
      { label: LABELS.email, before: null, after: email, written: true },
      { label: LABELS.role, before: null, after: ROLE_WORDS[role] },
      { label: LABELS.invitation, before: null, after: OPEN },
    ] as const;
    const open = invitations.find((each) => each.invitedEmail === email);
    if (open === undefined) return { kind: "card", facts };
    return open.role === role
      ? { kind: "unchanged", facts, outcome: invited(open, true) }
      : refused("other_role_open");
  },
  say: {
    en: ({ role, already }) =>
      already
        ? `An invitation as ${ROLE_WORDS[role].en} is open already.`
        : `The invitation as ${ROLE_WORDS[role].en} is ready.`,
    ja: ({ role, already }) =>
      already
        ? `${ROLE_WORDS[role].ja}としての招待がすでにあります。`
        : `${ROLE_WORDS[role].ja}としての招待を作成しました。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Invited, Refusal>> => {
    const { scope, actor, now } = context;
    const email = invitedEmail(input.email);
    if (email === null) return refused("invitation_email");
    const issued = await issueInvitation(scope, {
      email,
      role: input.role,
      invitedBy: actor.member.userId,
      now,
      mutation: await operationMutation(context, "member.invite", input),
    });
    if (!issued.ok) return { kind: "unavailable" };
    const { kind, invitation } = issued.value;
    if (invitation.role !== input.role) return refused("other_role_open");
    signalChat(scope, { kind: "organisation" });
    return { kind: "done", outcome: invited(invitation, kind === "open") };
  },
});

type Revoked = Readonly<{ invitationId: string }>;

export const invitationRevoke = defineOperation({
  id: "invitation.revoke",
  title: { en: "Revoke an invitation", ja: "招待を取り消す" },
  description:
    "End one open invitation to the shop. Give invitationId from members_read. Its link does not work after that. The person who got it cannot join with it, and a new invitation is possible.",
  words: {
    en: "cancel an invitation, take an invitation back, wrong email invited, withdraw an invite, they do not start after all",
    ja: "招待をやめる、招待を取り下げる、間違った人を招待した",
  },
  ...INVITATION_STEP,
  level: 3,
  input: Type.Object(
    { invitationId: INVITATION_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { invitationId: INVITATION_ID },
    { additionalProperties: false },
  ),
  subject: ({ invitationId }) => ({ type: "invitation", id: invitationId }),
  undo: { kind: "final" },
  card: async (
    { scope, now }: OperationCardContext<Env>,
    { invitationId },
  ): Promise<OperationCard<Refusal>> => {
    const invitation = (await listPendingInvitations(scope, now)).find(
      (each) => each.organisationInvitationId === invitationId,
    );
    return invitation === undefined
      ? refused("invitation_not_found")
      : {
          kind: "card",
          facts: [
            {
              label: LABELS.email,
              before: null,
              after: invitation.invitedEmail,
              written: true,
            },
            {
              label: LABELS.invitation,
              before: ROLE_WORDS[invitation.role],
              after: ENDED,
            },
          ],
        };
  },
  say: {
    en: () => "The invitation ended.",
    ja: () => "招待を取り消しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Revoked, Refusal>> => {
    const { scope, actor, now } = context;
    const { invitationId } = input;
    const revoked = await revokeInvitation(scope, {
      invitationId,
      revokedBy: actor.member.userId,
      now,
      mutation: await operationMutation(context, "invitation.revoke", input),
    });
    if (!revoked.ok)
      return revoked.error.code === "organisation_placement_conflict"
        ? { kind: "unavailable" }
        : refused("invitation_not_found");
    signalChat(scope, { kind: "organisation" });
    return { kind: "done", outcome: { invitationId } };
  },
});
