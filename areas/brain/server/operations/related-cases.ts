import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { inboxServices } from "@kiji-kinetics/area-inbox-contract/server/inbox-services";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  CaseContextCollectionMetadataView,
  CaseContextCollectionRelationshipView,
} from "@kiji-kinetics/control-api";
import { readCaseContextCollectionMetadata } from "@kiji-kinetics/conversation/case-context-discovery/metadata";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type } from "typebox";

/**
 * The decision of a person on one Case that Pantry found for the same matter
 * (FND-05), as an operation (FND-12). The "Related Cases" view of the Access
 * and data flow page and the chat agent ask for the same step.
 *
 * A confirmed Case goes to the mail agent as context of the matter, and an
 * agent never widens what an agent may read (Plan 200). So a person confirms
 * a Case with a press on the page, and the agent may ask only for a decision
 * that gives the mail agent less: reject and detach.
 */

type Decision = "confirm" | "reject" | "detach";
type RelationState = CaseContextCollectionRelationshipView["kind"];

/** The state that a decision needs, and the state after it. */
const STEPS: Readonly<
  Record<Decision, Readonly<{ from: RelationState; to: RelationState }>>
> = {
  confirm: { from: "suggested", to: "attached" },
  reject: { from: "suggested", to: "rejected" },
  detach: { from: "attached", to: "detached" },
};

const LABELS = {
  related: { en: "Related Case", ja: "関連する作業" },
  state: { en: "Its place in this matter", ja: "この件での扱い" },
  context: {
    en: "The mail agent can use it for this matter",
    ja: "メールエージェントがこの件で利用できる",
  },
} as const satisfies Readonly<Record<string, Words>>;

const STATES: Readonly<Record<RelationState, Words>> = {
  suggested: { en: "suggested", ja: "候補" },
  attached: { en: "attached", ja: "関連付け済み" },
  rejected: { en: "rejected", ja: "却下" },
  detached: { en: "detached", ja: "解除済み" },
};

const YES: Words = { en: "yes", ja: "はい" };
const NO: Words = { en: "no", ja: "いいえ" };

type StepContext = OperationCardContext<Env>;

type ReviewRefusal =
  | "related_case_confirm_on_page"
  | "related_case_missing"
  | "related_case_changed"
  | "related_case_state";

type Found = Readonly<{
  group: CaseContextCollectionMetadataView;
  relation: CaseContextCollectionRelationshipView;
}>;

/**
 * The group and the Case of a step, as the person who asks may know of them.
 * A group with a source that is hidden from that person is absent, as on the
 * page. A run with no person has no such reader.
 */
async function relationOf(
  { env, scope, actor }: StepContext,
  input: Readonly<{
    groupId: string;
    groupRevision: number | null;
    relationId: string;
    decision: Decision;
  }>,
): Promise<Found | OperationRefused<ReviewRefusal>> {
  if (actor.kind !== "person")
    throw new Error("A related Case needs a person who may read it");
  // Only the press of a person on the page attaches a Case.
  if (input.decision === "confirm" && actor.through !== "page")
    return refused("related_case_confirm_on_page");
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
  const stored = await organisation.readCaseContextCollection({
    organisationId: scope.organisationId,
    caseContextCollectionId: input.groupId,
  });
  const group = stored.ok
    ? await readCaseContextCollectionMetadata(
        env,
        { organisationId: scope.organisationId, userId: actor.member.userId },
        stored.value,
        inboxServices.use().verifyCaseContextSelection,
      )
    : null;
  const relation = group?.relationships.find(
    (one) => one.relationshipId === input.relationId,
  );
  if (group === null || relation === undefined)
    return refused("related_case_missing");
  // A page decides on the view that it showed.
  if (input.groupRevision !== null && input.groupRevision !== group.revision)
    return refused("related_case_changed");
  const { from, to } = STEPS[input.decision];
  if (relation.kind === to) return { group, relation };
  return group.lifecycle === "open" && relation.kind === from
    ? { group, relation }
    : refused("related_case_state");
}

export const relatedCaseReview = defineOperation({
  id: "related_case.review",
  title: {
    en: "Decide on a related Case",
    ja: "関連する作業の扱いを決める",
  },
  description:
    "Decide on one Case that Pantry found for the same matter as another Case, as a person does under Related Cases on the Access and data flow page. Give the groupId and the relationId of case_context_read. " +
    "decision reject declines a suggested Case. detach removes an attached Case from the matter, so the mail agent no longer uses it. " +
    "You cannot confirm a Case: a confirm gives the mail agent more to read, so a person confirms a related Case on the page. Never call this tool with decision confirm; tell the person to press Confirm under Related Cases. " +
    "Set groupRevision to null: Pantry takes the group of now. Ask only when the person names the Case and the decision.",
  input: Type.Object(
    {
      groupId: RECORD_ID,
      // A page gives the revision that it showed.
      groupRevision: orNull(Type.Integer({ minimum: 1, maximum: 1_000_000 })),
      relationId: RECORD_ID,
      decision: oneOf(["confirm", "reject", "detach"]),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      groupId: RECORD_ID,
      relationId: RECORD_ID,
      state: oneOf(["attached", "rejected", "detached"]),
      /** False: the Case had this state already. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    related_case_confirm_on_page: {
      status: 409,
      words: {
        en: "A person confirms a related Case on the page: Access and data flow, Related Cases. Nothing changed.",
        ja: "関連する作業の確認は、人が「アクセスとデータの流れ」のページの「関連する作業」で行います。変更していません。",
      },
      agent:
        "Tell the person to press Confirm on that page. Do not call the tool again in this turn.",
    },
    related_case_missing: {
      status: 404,
      words: {
        en: "No such related Case is open to you. Nothing changed.",
        ja: "その関連する作業は見つからないか、閲覧できません。変更していません。",
      },
      agent:
        "Call case_context_read for the groups of the Case. Do not guess a groupId or a relationId.",
    },
    related_case_changed: {
      status: 409,
      words: {
        en: "The related Cases changed. Reload them and decide again. Nothing changed.",
        ja: "関連する作業が変更されました。再読み込みして、もう一度決めてください。変更していません。",
      },
    },
    related_case_state: {
      status: 409,
      words: {
        en: "This Case is not in a state for that decision: only a suggested Case is confirmed or rejected, and only an attached Case is detached, while the matter is open. Nothing changed.",
        ja: "この作業はその操作ができる状態ではありません。確認と却下は候補の作業に、解除は関連付け済みの作業にだけ、件が未解決の間に行えます。変更していません。",
      },
      agent:
        "Read the group again with case_context_read and tell the person its state.",
    },
  },
  subject: ({ groupId }) => ({ type: "related_cases", id: groupId }),
  authority: {
    capability: CAPABILITY_KEYS.relatedCaseReview,
    role: "admin",
    readRole: "admin",
  },
  // Ids and a decision: the input holds no text.
  content: {
    scope: "context:related-cases",
    reaches: "organisation",
    readers: "asker",
  },
  // A decision changes what the mail agent reads for the matter, and no step
  // gives a Case the state "suggested" back. A confirm has no card: only the
  // press of a person on the page makes it.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "case_context_read",
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<ReviewRefusal>> => {
    const found = await relationOf(context, input);
    if ("kind" in found) return found;
    const { to } = STEPS[input.decision];
    return {
      kind: "card",
      facts: [
        { label: LABELS.related, before: null, after: found.relation.caseId },
        {
          label: LABELS.state,
          before: STATES[found.relation.kind],
          after: STATES[to],
        },
        {
          label: LABELS.context,
          before: found.relation.kind === "attached" ? YES : NO,
          after: to === "attached" ? YES : NO,
        },
      ],
    };
  },
  say: {
    en: ({ state, changed }) =>
      changed
        ? `The related Case is ${STATES[state].en}.`
        : `The related Case was ${STATES[state].en} already.`,
    ja: ({ state, changed }) =>
      changed
        ? `関連する作業を「${STATES[state].ja}」にしました。`
        : `関連する作業はすでに「${STATES[state].ja}」です。`,
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{
        groupId: string;
        relationId: string;
        state: "attached" | "rejected" | "detached";
        changed: boolean;
      }>,
      ReviewRefusal
    >
  > => {
    const found = await relationOf(context, input);
    if ("kind" in found) return found;
    const { env, scope, actor } = context;
    const state = STEPS[input.decision].to as
      "attached" | "rejected" | "detached";
    const done = (changed: boolean) =>
      ({
        kind: "done",
        outcome: {
          groupId: input.groupId,
          relationId: input.relationId,
          state,
          changed,
        },
      }) as const;
    if (found.relation.kind === state) return done(false);
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: scope.organisationId,
      now: Date.now(),
    });
    const reviewed = await organisation.reviewCaseContextCollectionRelationship(
      {
        organisationId: scope.organisationId,
        actorId: actor.member.userId,
        caseContextCollectionId: input.groupId,
        body: {
          commandId: `review_${(await sha256Hex(context.key)).slice(0, 32)}`,
          expectedRevision: found.group.revision,
          decision: {
            kind: input.decision,
            relationshipId: input.relationId,
          },
        },
      },
    );
    if (reviewed.ok) return done(true);
    switch (reviewed.error.code) {
      case "case_context_collection_relationship_unavailable":
        return refused("related_case_missing");
      case "case_context_collection_relationship_conflict":
        return refused("related_case_changed");
      case "case_context_collection_relationship_invalid":
        return refused("related_case_state");
      default:
        // The Actor did not take the step: nothing changed.
        return { kind: "unavailable" };
    }
  },
});
