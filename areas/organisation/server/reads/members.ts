import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { listOrganisationMemberProfiles } from "@kiji-kinetics/tenancy/data/control-plane";
import { listPendingInvitations } from "@kiji-kinetics/tenancy/organisation-access/invitations";
import { Type } from "typebox";

const MEMBERS = 100;
const INVITATIONS = 50;

export const ROLES = ["owner", "admin", "operator", "viewer"] as const;
export const ROLE = oneOf(ROLES);

export const membersRead = defineRead({
  id: "members.read",
  title: { en: "Members of the shop", ja: "メンバー" },
  description:
    "Read who works here in Pantry: each member with their role, and the invitations that nobody accepted yet. Use it also for who may do this: an owner or an admin changes settings, people and access, an operator does the daily work, and a viewer only reads. For one permission call access_read. youAre is the person who asks. Its personId goes into access_read and access_reason_read. It gives no invitation link: an owner or an admin gets the link on the Organisation settings, at the invitation.",
  words: {
    en: "who works here, staff, team, members, who is the owner, who is an admin, who can do this, role of a person, open invitations, did they accept the invitation, email of a colleague",
    ja: "だれが働いていますか、スタッフ、チーム、メンバー、オーナーはだれですか、管理者はだれですか、この人の役割、招待中の人、招待は承認されましたか、同僚のメール",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "members", id: null }),
  view: Type.Object({
    youAre: RECORD_ID,
    members: Type.Object(
      boundedList(
        "list",
        Type.Object({
          personId: RECORD_ID,
          name: writtenText("member", 200),
          role: ROLE,
          email: writtenText("member", 320),
          since: ISO_TIME,
        }),
        MEMBERS,
      ),
    ),
    invitations: Type.Object(
      boundedList(
        "list",
        Type.Object({
          invitationId: RECORD_ID,
          email: writtenText("member", 320),
          role: ROLE,
          sentAt: ISO_TIME,
          endsAt: ISO_TIME,
        }),
        INVITATIONS,
      ),
    ),
  }),
  run: async ({ env, scope, member, now }: ReadContext<Pick<Env, "DB">>) => {
    const [members, invitations] = await Promise.all([
      listOrganisationMemberProfiles({
        db: scope.database,
        identityDatabase: env.DB,
        organisationId: scope.organisationId,
      }),
      listPendingInvitations(scope, now),
    ]);
    return {
      kind: "found",
      view: {
        youAre: member.personId,
        members: {
          list: members.map((person) => ({
            personId: person.personId,
            name: person.displayName,
            role: person.role,
            email: person.email,
            since: isoTime(person.createdAt),
          })),
          more: members.length > MEMBERS,
        },
        invitations: {
          list: invitations.map((invitation) => ({
            invitationId: invitation.organisationInvitationId,
            email: invitation.invitedEmail,
            role: invitation.role,
            sentAt: isoTime(invitation.createdAt),
            endsAt: isoTime(invitation.expiresAt),
          })),
          more: invitations.length > INVITATIONS,
        },
      },
    };
  },
});
