import { listOpenWorkflowProposals } from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";
import type { OperatorConfigurationDraftState } from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";
import type { BakeryWorkflowDocument } from "@kiji-kinetics/bakery-workflow";
import {
  draftSeed,
  stepExecutorKind,
  stepSeconds,
  stepWorkers,
} from "@kiji-kinetics/bakery-workflow/draft";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { isRecord } from "@kiji-kinetics/std";
import { Type } from "typebox";

import { readOwnWorkflowProposal } from "../bakery/workflow-proposals";
import {
  readCurrentWorkflow,
  readWorkflowDocument,
} from "../bakery/workflow-revisions";

const STEPS = 80;
/** Workers, machines or earlier steps of one step. */
const PER_STEP = 12;
const CHANGED = 40;

const RECIPE_ID = Type.String({
  pattern: "^[a-z0-9][a-z0-9-]{0,127}$",
  description: "The workflowId of a recipe, from recipe_workflow_read.",
});

const STEP_KINDS = [
  "work",
  "wait",
  "machine_program",
  "robot",
  "check",
  "after_check",
  "other",
] as const;

/** The words of a step kind, from the kind of its executor. */
const KIND_OF: Readonly<Record<string, (typeof STEP_KINDS)[number]>> = {
  attended: "work",
  declared: "wait",
  batch: "machine_program",
  native: "robot",
  inspection: "check",
  "after-inspection": "after_check",
};

const STEP_LIST = Type.Object({
  ...boundedList(
    "items",
    Type.Object({
      workflow: RECORD_ID,
      key: RECORD_ID,
      label: writtenText("member", 160),
      kind: oneOf(STEP_KINDS),
      seconds: orNull(Type.Number()),
      /** The keys of the steps that end before this one starts. */
      after: Type.Array(RECORD_ID, { maxItems: PER_STEP }),
      workers: Type.Array(RECORD_ID, { maxItems: PER_STEP }),
      ...boundedList(
        "equipment",
        Type.Object({ name: RECORD_ID, units: Type.Integer() }),
        PER_STEP,
      ),
    }),
    STEPS,
  ),
  total: Type.Integer(),
});

/** The steps of a recipe document, in the order of the recipe. */
function stepsOf(document: BakeryWorkflowDocument) {
  const { resources } = document.world;
  const people = new Set(
    resources.flatMap(({ id, kind }) =>
      kind === "worker" ? [String(id)] : [],
    ),
  );
  /** The time of each program of the machines, in microseconds. */
  const programs = new Map<string, number>(
    resources.flatMap((resource) =>
      resource.kind === "batch"
        ? resource.programs.map(
            ({ id, duration }) =>
              [
                `${String(resource.id)}/${String(id)}`,
                Number(duration),
              ] as const,
          )
        : [],
    ),
  );
  const { nodes, edges } = draftSeed(document);
  return {
    items: nodes.map(({ workflow, key, label, body }) => {
      const machine = machineProgramOf(body.executor);
      const program = machine === null ? undefined : programs.get(machine.key);
      return {
        workflow,
        key,
        label,
        kind: KIND_OF[stepExecutorKind(body)] ?? "other",
        seconds:
          program === undefined ? stepSeconds(body) : program / 1_000_000,
        after: edges.flatMap((edge) =>
          edge.workflow === workflow && edge.to === key ? [edge.from] : [],
        ),
        workers: [...(stepWorkers(body) ?? [])],
        equipment: [
          ...(machine === null ? [] : [{ name: machine.name, units: 1 }]),
          ...claimsOf(body.claims).filter(
            ({ name }) => !people.has(name) && name !== machine?.name,
          ),
        ],
        more: false,
      };
    }),
    more: nodes.length > STEPS,
    total: nodes.length,
  };
}

/** The machine and the program that a batch step runs. */
function machineProgramOf(
  executor: unknown,
): Readonly<{ name: string; key: string }> | null {
  return isRecord(executor) &&
    executor.kind === "batch" &&
    typeof executor.resource === "string" &&
    typeof executor.program === "string"
    ? {
        name: executor.resource,
        key: `${executor.resource}/${executor.program}`,
      }
    : null;
}

/** The machines and places that a step holds while it runs. */
function claimsOf(
  claims: unknown,
): readonly Readonly<{ name: string; units: number }>[] {
  return Array.isArray(claims)
    ? claims.flatMap((claim: unknown) =>
        isRecord(claim) &&
        typeof claim.resource === "string" &&
        typeof claim.units === "number"
          ? [{ name: claim.resource, units: claim.units }]
          : [],
      )
    : [];
}

/** The published steps of one recipe, as the Workflow page shows them. */
export const recipeStepsRead = defineRead({
  id: "recipe_steps.read",
  title: { en: "Steps of a recipe", ja: "レシピの工程" },
  description:
    "Read the published workflow of one recipe: each step with its time in seconds, the steps before it (after), the workers who can do it, and the equipment that it holds. Use it for questions about time, people and machines. kind work is done by a person or a robot arm, wait needs nobody, and check is a decision; seconds null means that the step has no fixed time. For the list of recipes, their workflowId, the last run and the digest for a change, call recipe_workflow_read. For a change that waits for this person, call recipe_proposal_read. For ingredients, call recipe_read.",
  words: {
    en: "steps of the recipe, how long does it take to make, which oven does it use, which machine, who can do this step, mixing time, baking time, longest step, equipment for the recipe, prep time, how long does the dough rest, minutes to shape, proof and bake, one person or two people, work alone",
    ja: "レシピの工程、作るのに何分かかりますか、どのオーブンを使いますか、使う機械、誰ができますか、ミキシングの時間、焼成時間、いちばん長い工程、必要な設備、仕込み時間、生地を休ませる時間、成形、一人で作れる、何人必要",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { workflowId: RECIPE_ID },
    { additionalProperties: false },
  ),
  subject: ({ workflowId }) => ({ type: "recipe_workflow", id: workflowId }),
  view: Type.Object({
    workflowId: RECORD_ID,
    title: writtenText("member", 160),
    version: Type.Integer(),
    publishedAt: ISO_TIME,
    steps: STEP_LIST,
  }),
  run: async ({ env, scope }: ReadContext<Env>, { workflowId }) => {
    const current = await readCurrentWorkflow(
      env,
      scope.database,
      scope.organisationId,
      workflowId,
    );
    if (current === null) return { kind: "missing" };
    const { document, receipt } = current;
    return {
      kind: "found",
      view: {
        workflowId,
        title: document.title,
        version: receipt.revision,
        publishedAt: isoTime(receipt.appliedAt),
        steps: stepsOf(document),
      },
    };
  },
});

const PROPOSAL_STATES = ["waits", "approved", "declined", "expired"] as const;

/** A proposal that nobody decided in its time is expired, also in an old row. */
function proposalState(
  state: OperatorConfigurationDraftState,
  expiresAt: number,
  now: number,
): (typeof PROPOSAL_STATES)[number] {
  switch (state) {
    case "pending":
      return expiresAt > now ? "waits" : "expired";
    case "confirmed":
    case "settled":
      return "approved";
    case "cancelled":
      return "declined";
    case "expired":
      return "expired";
  }
}

/** A change of a recipe that an agent proposed to this person. */
export const recipeProposalRead = defineRead({
  id: "recipe_proposal.read",
  title: { en: "Proposed recipe change", ja: "レシピの変更案" },
  description:
    "Read one change of a recipe that an agent proposed to this person: the reason, what it adds, changes and removes, and all steps of the recipe after the change with their times, workers and equipment. Give proposalId null for the newest one that waits for this person. A proposal belongs to the person who asked for it: for any other person it does not exist. The person approves or declines it in the chat or on the Workflow page. For the steps in use now, call recipe_steps_read.",
  words: {
    en: "proposed change of the recipe, what would change, suggestion for the workflow, recipe proposal, compare the new steps, waiting recipe change, why did you suggest it, add a step, accept the change of a recipe, answer the suggestion",
    ja: "レシピの変更案、何が変わりますか、提案された工程、承認待ちのレシピ、新しい手順、変更の理由、提案の内容、まだ返事をしていない変更、手順を足す",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(
    { workflowId: RECIPE_ID, proposalId: orNull(RECORD_ID) },
    { additionalProperties: false },
  ),
  subject: ({ workflowId, proposalId }) => ({
    type: "recipe_proposal",
    id: proposalId ?? `newest:${workflowId}`,
  }),
  view: Type.Object({
    proposalId: RECORD_ID,
    workflowId: RECORD_ID,
    title: writtenText("member", 160),
    state: oneOf(PROPOSAL_STATES),
    proposedAt: ISO_TIME,
    expiresAt: ISO_TIME,
    reason: writtenText("pantry", 1000),
    change: Type.Object({
      added: Type.Array(writtenText("member", 160), { maxItems: CHANGED }),
      changed: Type.Array(writtenText("member", 160), { maxItems: CHANGED }),
      removed: Type.Array(writtenText("member", 160), { maxItems: CHANGED }),
      /** The new and the removed links between two steps. */
      links: Type.Integer(),
      more: Type.Boolean(),
    }),
    steps: STEP_LIST,
  }),
  run: async ({ env, scope, member, now }: ReadContext<Env>, input) => {
    const { database, organisationId } = scope;
    const { workflowId } = input;
    const draftId =
      input.proposalId ??
      (
        await listOpenWorkflowProposals(
          database,
          organisationId,
          workflowId,
          member.userId,
          now,
        )
      )[0]?.draftId;
    if (draftId === undefined) return { kind: "missing" };
    const proposal = await readOwnWorkflowProposal(database, organisationId, {
      workflowId,
      draftId,
      userId: member.userId,
    });
    if (proposal === null) return { kind: "missing" };
    const { draft, change } = proposal;
    const document = await readWorkflowDocument(
      env,
      organisationId,
      change.proposedDigest,
    );
    if (document === null) return { kind: "unavailable" };
    const { added, changed, removed, arrows } = change.change;
    return {
      kind: "found",
      view: {
        proposalId: draft.draftId,
        workflowId,
        title: change.title,
        state: proposalState(draft.state, draft.expiresAt, now),
        proposedAt: isoTime(draft.createdAt),
        expiresAt: isoTime(draft.expiresAt),
        reason: change.reason,
        change: {
          added: [...added],
          changed: [...changed],
          removed: [...removed],
          links: arrows,
          more: false,
        },
        steps: stepsOf(document),
      },
    };
  },
});
