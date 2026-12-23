import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import { explainAccessDecision } from "@kiji-kinetics/authority/access-control/decision-explanation";
import { readAccessControlView } from "@kiji-kinetics/authority/access-control/read-model";
import { opaqueSubjectReference } from "@kiji-kinetics/authority/access-control/references";
import type { AccessControlView } from "@kiji-kinetics/authority/access-control/view";
import { CAPABILITY_CATALOGUE } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CapabilityDefinition } from "@kiji-kinetics/contracts";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import {
  listOrganisationMembers,
  roleMayConfigure,
  type OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";
import { ROLE, ROLES } from "./members";

const CAPABILITIES = 120;
const HOLDERS = 20;
/** The places of one capability that a reason explains one by one. */
const PLACES = 5;

const MODE = oneOf(["enabled", "approval_required", "disabled"]);
const HOLDER = Type.Object({
  kind: oneOf([
    "organisation_role",
    "person",
    "conversation",
    "workflow",
    "agent_mailbox",
    "whatsapp_support",
    "case",
    "project",
    "chat_conversation",
  ]),
  name: writtenText("member", 300),
  /** The account that the permission is for, or null for Pantry itself. */
  place: orNull(writtenText("member", 300)),
  since: orNull(ISO_TIME),
});

/** Who may do what in the shop. */
export const accessRead = defineRead({
  id: "access.read",
  title: { en: "Who may do what", ja: "だれが何をできるか" },
  description:
    "Read who may use which permission (a capability). search finds capabilities by their name or description in English or Japanese, or by capabilityId, for example payout. personId, from members_read, gives what one person may do through their role or in person. holders are the roles, people, mailboxes and chats that hold it. mode disabled means that nobody can use it now, and approval_required means that a person must approve each use. With no search and no person it gives the names and the counts only. To explain one refusal call access_reason_read.",
  words: {
    en: "who may do this, who can approve payouts, who is allowed to, permissions, access rights, what may the staff do, what is Aiko allowed to do, which permissions does the agent have, which roles may change it, which role is allowed to change the menu",
    ja: "だれができますか、権限、アクセス権、支払いを承認できる人、スタッフは何ができますか、Pantryで何ができますか、この人は何をしてよいですか、エージェントの権限、許可、どの役割ができますか、変更する権限、承認する権限があるのはだれ",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    {
      search: orNull(Type.String({ pattern: "^[^\\n]{1,100}$" })),
      personId: orNull(RECORD_ID),
    },
    { additionalProperties: false },
  ),
  subject: ({ personId }) => ({ type: "access", id: personId }),
  view: Type.Object({
    person: orNull(
      Type.Object({ name: writtenText("member", 200), role: ROLE }),
    ),
    ...boundedList(
      "capabilities",
      Type.Object({
        capabilityId: CODE_WORD,
        name: writtenText("pantry", 200),
        mode: MODE,
        holderCount: Type.Integer(),
        ...boundedList("holders", HOLDER, HOLDERS),
      }),
      CAPABILITIES,
    ),
  }),
  run: async ({ scope, member }: ReadContext<unknown>, input) => {
    const person =
      input.personId === null ? null : await findMember(scope, input.personId);
    if (person === undefined) return { kind: "missing" };
    const wanted = new Set(
      CAPABILITY_CATALOGUE.filter(capabilityMatches(input.search)).map(
        ({ capabilityId }) => capabilityId,
      ),
    );
    const access = await readAccessControlView({
      db: scope.database,
      organisationId: scope.organisationId,
      requesterRole: member.role,
      grantOffset: 0,
      sourcePolicyOffset: 0,
      includeGrant: (grant) =>
        grant.lifecycle.kind === "active" &&
        wanted.has(grant.target.capabilityId) &&
        (person === null || grantReachesPerson(grant, person)),
    });
    if (!access.ok) return { kind: "unavailable" };
    const named = input.search !== null || person !== null;
    const capabilities = access.value.capabilities.filter(
      ({ definition, activeGrantCount }) =>
        wanted.has(definition.capabilityId) &&
        (person === null || activeGrantCount > 0),
    );
    return {
      kind: "found",
      view: {
        person:
          person === null
            ? null
            : { name: person.displayName, role: person.role },
        capabilities: capabilities.map((capability) => {
          const holders = named
            ? holdersOf(access.value, capability.definition.capabilityId)
            : [];
          return {
            capabilityId: capability.definition.capabilityId,
            name: capability.definition.label,
            mode: capability.mode,
            holderCount: capability.activeGrantCount,
            holders: holders.slice(0, HOLDERS),
            more:
              capability.activeGrantCount > Math.min(holders.length, HOLDERS),
          };
        }),
        more: capabilities.length > CAPABILITIES,
      },
    };
  },
});

/** Why a person may or may not do one thing, and who can change it. */
export const accessReasonRead = defineRead({
  id: "access_reason.read",
  title: { en: "Why a person may not do this", ja: "できない理由" },
  description:
    "Explain why one person may or may not use one capability, in words that you can repeat. capabilityId comes from access_read or from a refusal, and personId from members_read; null is the person who asks. missing says what to change: grant means that neither the role nor the person holds the permission, switched_off means that the capability is off for everybody, connection means that the account behind it does not work. heldBy says who holds the permission now, and changedBy says which roles can give it on the Access page. If answer is allowed and the page still refuses, the page needs a higher role.",
  words: {
    en: "why can I not do this, why was I refused, permission denied, not allowed, who can give me access, what permission is missing, why can the agent not do it, access denied, why may I not, permission required",
    ja: "なぜできませんか、権限がありません、拒否された理由、許可されていません、だれに頼めばいいですか、足りない権限、エージェントができない理由、アクセスできません、なぜ私はできないのですか、シフトを変更できない、メニューを公開できない、支払いを承認できない、仕入先に支払えない、拒否されたのはなぜ",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { capabilityId: CODE_WORD, personId: orNull(RECORD_ID) },
    { additionalProperties: false },
  ),
  subject: ({ capabilityId }) => ({ type: "capability", id: capabilityId }),
  view: Type.Object({
    person: Type.Object({
      personId: RECORD_ID,
      name: writtenText("member", 200),
      role: ROLE,
    }),
    capability: Type.Object({
      capabilityId: CODE_WORD,
      name: writtenText("pantry", 200),
      description: writtenText("pantry", 500),
      mode: MODE,
    }),
    /** The best answer of the places. */
    answer: oneOf(["allowed", "approval_required", "denied", "unavailable"]),
    missing: Type.Array(
      oneOf(["grant", "switched_off", "connection", "membership"]),
      { maxItems: 4 },
    ),
    places: Type.Object(
      boundedList(
        "list",
        Type.Object({
          place: orNull(writtenText("member", 300)),
          answer: oneOf([
            "allowed",
            "approval_required",
            "denied",
            "unavailable",
          ]),
          reason: orNull(writtenText("pantry", 300)),
          nextStep: orNull(writtenText("pantry", 300)),
        }),
        PLACES,
      ),
    ),
    heldBy: Type.Object(boundedList("list", HOLDER, HOLDERS)),
    changedBy: Type.Array(ROLE, { maxItems: 4 }),
  }),
  run: async (
    { env, scope, member, now }: ReadContext<Env>,
    { capabilityId, personId },
  ) => {
    const definition = CAPABILITY_CATALOGUE.find(
      (candidate) => candidate.capabilityId === capabilityId,
    );
    const person = await findMember(scope, personId ?? member.personId);
    if (definition === undefined || person === undefined)
      return { kind: "missing" };
    const access = await readAccessControlView({
      db: scope.database,
      organisationId: scope.organisationId,
      requesterRole: member.role,
      grantOffset: 0,
      sourcePolicyOffset: 0,
      includeGrant: ({ lifecycle, target }) =>
        lifecycle.kind === "active" && target.capabilityId === capabilityId,
    });
    if (!access.ok) return { kind: "unavailable" };
    const capability = access.value.capabilities.find(
      (candidate) => candidate.definition.capabilityId === capabilityId,
    );
    if (capability === undefined) return { kind: "unavailable" };
    // Several holders can have a grant for the same place: it is explained once.
    const targets = [
      ...new Map(
        access.value.grants.items.map(({ resource }) => [
          resource.targetRefId,
          resource,
        ]),
      ).values(),
    ];
    const subjectRef = {
      subjectRefId: await opaqueSubjectReference(scope.organisationId, {
        kind: "person",
        firstId: person.personId,
        secondId: null,
        revision: 1,
      }),
      revision: 1,
    };
    const places = await Promise.all(
      targets.slice(0, PLACES).map(async (target) => {
        const explanation = await explainAccessDecision({
          scope,
          env,
          organisationId: scope.organisationId,
          requesterMembership: member,
          question: {
            kind: "capability",
            authoritySubjectRef: subjectRef,
            capabilityRef: {
              capabilityId: definition.capabilityId,
              capabilityVersion: definition.capabilityVersion,
            },
            targetRef: {
              targetRefId: target.targetRefId,
              revision: target.revision,
            },
          },
          now,
        });
        return {
          stage: "stage" in explanation ? explanation.stage : null,
          view: {
            place: placeOf(target),
            answer: explanation.kind,
            reason: "reason" in explanation ? explanation.reason : null,
            nextStep:
              "remediation" in explanation ? explanation.remediation : null,
          },
        };
      }),
    );
    const answer = bestAnswer(places.map(({ view }) => view.answer));
    const holders = holdersOf(access.value, definition.capabilityId);
    return {
      kind: "found",
      view: {
        person: {
          personId: person.personId,
          name: person.displayName,
          role: person.role,
        },
        capability: {
          capabilityId: definition.capabilityId,
          name: definition.label,
          description: definition.description,
          mode: capability.mode,
        },
        answer,
        missing:
          answer === "allowed" || answer === "approval_required"
            ? []
            : missingParts(
                places.map(({ stage }) => stage),
                capability.mode === "disabled",
              ),
        places: {
          list: places.map(({ view }) => view),
          more: targets.length > PLACES,
        },
        heldBy: {
          list: holders.slice(0, HOLDERS),
          more: capability.activeGrantCount > Math.min(holders.length, HOLDERS),
        },
        changedBy: ROLES.filter(roleMayConfigure),
      },
    };
  },
});

type Answer = "allowed" | "approval_required" | "denied" | "unavailable";

/** The answer of the best place. No place at all is a permission of nobody. */
function bestAnswer(answers: readonly Answer[]): Answer {
  for (const answer of ["allowed", "approval_required", "unavailable"] as const)
    if (answers.includes(answer)) return answer;
  return "denied";
}

function missingParts(
  stages: readonly (string | null)[],
  switchedOff: boolean,
): ("grant" | "switched_off" | "connection" | "membership")[] {
  return [
    ...(stages.length === 0 || stages.includes("grant_selection")
      ? (["grant"] as const)
      : []),
    ...(switchedOff ? (["switched_off"] as const) : []),
    ...(stages.includes("resource_lifecycle") ? (["connection"] as const) : []),
    ...(stages.includes("membership") ? (["membership"] as const) : []),
  ];
}

/** Undefined for an id that is not a member of the shop now. */
async function findMember(
  scope: ReadContext<unknown>["scope"],
  personId: string,
): Promise<OrganisationMember | undefined> {
  const members = await listOrganisationMembers({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  return members.find((candidate) => candidate.personId === personId);
}

function grantReachesPerson(
  { subject }: AccessGrant,
  { personId, role }: OrganisationMember,
): boolean {
  return subject.kind === "organisation_role"
    ? subject.role === role
    : subject.kind === "person" && subject.personId === personId;
}

/** Each word of the search is in the id, the English or the Japanese text. */
function capabilityMatches(
  search: string | null,
): (definition: CapabilityDefinition) => boolean {
  const words = (search ?? "").toLowerCase().split(/\s+/u).filter(Boolean);
  return ({ capabilityId, label, description }) => {
    const text = [
      capabilityId,
      label,
      description,
      CAPABILITY_TEXTS.in("ja", label),
      CAPABILITY_TEXTS.in("ja", description),
    ]
      .join("\n")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  };
}

function holdersOf(access: AccessControlView, capabilityId: string) {
  return access.grants.items
    .filter(({ capability }) => capability.capabilityId === capabilityId)
    .map(({ subject, resource, lifecycle }) => ({
      kind: subject.kind,
      name: subject.label,
      place: placeOf(resource),
      since:
        lifecycle.kind === "active" ? isoTime(lifecycle.activatedAt) : null,
    }));
}

function placeOf(
  resource: AccessControlView["grants"]["items"][number]["resource"],
): string | null {
  return resource.kind === "platform" ? null : resource.label;
}
