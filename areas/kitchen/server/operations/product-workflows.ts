import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  KitchenProductWorkflow,
  KitchenProductWorkflowListResponse,
} from "@kiji-kinetics/kitchen-control-api";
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
import { orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  deleteKitchenProductWorkflow,
  listKitchenProductWorkflows,
  readProductWorkflowBoard,
  setKitchenProductWorkflow,
} from "../scenarios/product-workflows";

/**
 * The link of a product to its recipe workflow at one location (Plan 107
 * phase 1B, KIT-02), as operations (FND-12). The Simulator and the agent set
 * and remove a link through the same store functions. The simulation of a
 * day of sales and the oven time of the bake plan read the links.
 */

const WORKFLOW = "^[a-z0-9][a-z0-9-]{0,127}$";

const place = {
  locationId: Type.Unsafe<string>(
    textLimit({ type: "string", minLength: 1, maxLength: 128 }),
  ),
  inventoryItemId: Type.Unsafe<string>(
    textLimit({ type: "string", minLength: 1, maxLength: 255 }),
  ),
};

type Place = Readonly<{ locationId: string; inventoryItemId: string }>;

type LinkRefusal =
  | "product_workflow_invalid"
  | "product_workflow_recipe_missing"
  | "product_workflow_stale"
  | "product_workflow_not_found";

const READ_LINKS = "Call kitchen_product_workflows_read before you try again.";

const LINK_REFUSALS: Readonly<Record<LinkRefusal, OperationRefusal>> = {
  product_workflow_invalid: {
    status: 422,
    words: {
      en: "The location or the product of this link is not valid. Nothing changed.",
      ja: "このリンクの場所または商品が正しくありません。変更していません。",
    },
    agent:
      "Give a locationId and an inventoryItemId from kitchen_product_workflows_read.",
  },
  product_workflow_recipe_missing: {
    status: 409,
    words: {
      en: "This recipe workflow has no applied version. Apply it in Kitchen first. Nothing changed.",
      ja: "このレシピのワークフローには適用済みのバージョンがありません。先にキッチンで適用してください。変更していません。",
    },
    agent:
      "Use a workflowId of appliedWorkflows from kitchen_product_workflows_read, or tell the person to apply the recipe workflow first.",
  },
  product_workflow_stale: {
    status: 409,
    words: {
      en: "Another person changed this link. Look at it again. Nothing changed.",
      ja: "ほかの人がこのリンクを変更しました。もう一度確認してください。変更していません。",
    },
    agent: READ_LINKS,
  },
  product_workflow_not_found: {
    status: 404,
    words: {
      en: "This product has no link at that location. Nothing changed.",
      ja: "この商品にはその場所のリンクがありません。変更していません。",
    },
    agent: READ_LINKS,
  },
};

/**
 * What the link and its removal share. The bake plan takes the oven time of
 * a product from its link, so a person answers each step. The answer holds
 * no id of the recipe of before, so no step gives a link back.
 */
const LINK_STEP = {
  refusals: LINK_REFUSALS,
  subject: ({ inventoryItemId }: Place) => ({
    type: "kitchen_product_workflow",
    id: inventoryItemId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.kitchenProductWorkflowEdit,
    // An owner or an admin sets the links in the Simulator.
    role: "admin",
    readRole: "viewer",
  },
  // The input holds ids and a revision, and no text.
  content: {
    scope: "kitchen-product-workflows:shop",
    reaches: "organisation",
    readers: "asker",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "kitchen_product_workflows_read",
} as const;

const LABELS = {
  product: { en: "Product", ja: "商品" },
  recipe: { en: "Recipe workflow", ja: "レシピのワークフロー" },
} as const satisfies Readonly<Record<string, Words>>;

type Board = KitchenProductWorkflowListResponse;

function boardOf(
  { env, scope, actor }: OperationCardContext<Env>,
  locationId: string,
): Promise<Board> {
  return readProductWorkflowBoard({
    env,
    scope,
    actor: actor.kind === "person" ? actor.member.userId : actor.workflowId,
    locationId,
  });
}

function linkOf(
  board: Board,
  { inventoryItemId }: Place,
): KitchenProductWorkflow | null {
  return (
    board.bindings.find((each) => each.inventoryItemId === inventoryItemId) ??
    null
  );
}

/**
 * The lines of a link. The name of a product and the title of a recipe are
 * text of a person, so each is the value of its line. A product or a recipe
 * that the board does not name shows its id.
 */
function linkFacts(
  board: Board,
  item: Place,
  workflowId: string | null,
): readonly OperationFact[] {
  const title = (id: string | null | undefined) =>
    id === null || id === undefined
      ? null
      : (board.appliedWorkflows.find((each) => each.workflowId === id)?.title ??
        id);
  const product =
    board.catalogProducts.find(
      (each) => each.inventoryItemId === item.inventoryItemId,
    )?.productName ?? item.inventoryItemId;
  return [
    { label: LABELS.product, before: null, after: product, written: true },
    {
      label: LABELS.recipe,
      before: title(linkOf(board, item)?.workflowId),
      after: title(workflowId),
      written: true,
    },
  ];
}

/** The link of a product at a location, from the store alone. */
async function linkAt(
  scope: OperationContext<Env>["scope"],
  { locationId, inventoryItemId }: Place,
): Promise<KitchenProductWorkflow | null> {
  const links = await listKitchenProductWorkflows(
    scope.database,
    scope.organisationId,
    locationId,
  );
  return links.find((each) => each.inventoryItemId === inventoryItemId) ?? null;
}

/** True: another person changed the link after the page read it. */
function differs(given: number | null, current: number | null): boolean {
  if (given === null) return false;
  return given === 0 ? current !== null : given !== current;
}

const bindInput = Type.Object(
  {
    ...place,
    workflowId: Type.String({ pattern: WORKFLOW }),
    /** The stock place that the batch goes to. Null: the one of the link. */
    outputDestinationId: orNull(
      Type.Unsafe<string>(
        textLimit({ type: "string", minLength: 1, maxLength: 128 }),
      ),
    ),
    /**
     * The revision that a page read, and 0 for a product with no link. Null:
     * the link of now, for the agent.
     */
    expectedRevision: orNull(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

const bindOutcome = Type.Object(
  {
    revision: Type.Integer({ minimum: 1 }),
    /** False: the product had this link already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const kitchenProductWorkflowBind = defineOperation({
  id: "kitchen_product_workflow.bind",
  title: {
    en: "Link a product to a recipe workflow",
    ja: "商品をレシピのワークフローにリンク",
  },
  description:
    "Link one product of the shop at one location to an applied recipe workflow, as an owner or an admin does in the Simulator. Give the locationId, the inventoryItemId and a workflowId of appliedWorkflows, each from kitchen_product_workflows_read. outputDestinationId: null. expectedRevision: null. " +
    "A product has one link at a location: a new link takes the place of the link of before. The simulation of a day of sales and the oven time of the bake plan use the link. No stock and no order changes.",
  input: bindInput,
  outcome: bindOutcome,
  ...LINK_STEP,
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<LinkRefusal>> => {
    const board = await boardOf(context, input.locationId);
    if (
      !board.appliedWorkflows.some(
        (each) => each.workflowId === input.workflowId,
      )
    )
      return refused("product_workflow_recipe_missing");
    if (differs(input.expectedRevision, linkOf(board, input)?.revision ?? null))
      return refused("product_workflow_stale");
    return {
      kind: "card",
      facts: linkFacts(board, input, input.workflowId),
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The product is linked to the recipe workflow."
        : "The product had this link already.",
    ja: ({ changed }) =>
      changed
        ? "商品をレシピのワークフローにリンクしました。"
        : "この商品はすでにリンクされています。",
  },
  run: async (
    { scope, actor, now }: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof bindOutcome>, LinkRefusal>> => {
    const current = await linkAt(scope, input);
    const { expectedRevision: given } = input;
    const set = await setKitchenProductWorkflow(
      scope.database,
      scope.organisationId,
      {
        locationId: input.locationId,
        inventoryItemId: input.inventoryItemId,
        workflowId: input.workflowId,
        outputDestinationId:
          input.outputDestinationId ?? current?.outputDestinationId ?? null,
        expectedRevision:
          given === null ? (current?.revision ?? null) : given || null,
      },
      actor.member.userId,
      now,
    );
    if (!set.ok) return refused(set.error.code);
    return {
      kind: "done",
      outcome: {
        revision: set.value.binding.revision,
        changed: set.value.kind === "written",
      },
    };
  },
});

const unbindOutcome = Type.Object(
  {
    /** False: the product had no link at this location. */
    unbound: Type.Boolean(),
  },
  { additionalProperties: false },
);

export const kitchenProductWorkflowUnbind = defineOperation({
  id: "kitchen_product_workflow.unbind",
  title: {
    en: "Remove the recipe workflow of a product",
    ja: "商品のレシピのワークフローを外す",
  },
  description:
    "Remove the link of one product at one location to its recipe workflow, as an owner or an admin does in the Simulator. Give the locationId and the inventoryItemId from kitchen_product_workflows_read. expectedRevision: null. " +
    "The simulation of a day of sales then counts the product as one with no model. The recipe workflow stays.",
  input: Type.Object(
    {
      ...place,
      expectedRevision: orNull(Type.Integer({ minimum: 1 })),
    },
    { additionalProperties: false },
  ),
  outcome: unbindOutcome,
  ...LINK_STEP,
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<LinkRefusal>> => {
    const board = await boardOf(context, input.locationId);
    const current = linkOf(board, input);
    if (current === null) return refused("product_workflow_not_found");
    if (differs(input.expectedRevision, current.revision))
      return refused("product_workflow_stale");
    return { kind: "card", facts: linkFacts(board, input, null) };
  },
  say: {
    en: ({ unbound }) =>
      unbound
        ? "The product has no recipe workflow now."
        : "The product had no link at that location.",
    ja: ({ unbound }) =>
      unbound
        ? "商品のレシピのワークフローを外しました。"
        : "この商品にはその場所のリンクがありませんでした。",
  },
  run: async (
    { scope }: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Static<typeof unbindOutcome>, LinkRefusal>> => {
    const current = await linkAt(scope, input);
    // A second run finds no link: the first run took it.
    if (current === null) return { kind: "done", outcome: { unbound: false } };
    const removed = await deleteKitchenProductWorkflow(
      scope.database,
      scope.organisationId,
      {
        locationId: input.locationId,
        inventoryItemId: input.inventoryItemId,
        expectedRevision: input.expectedRevision ?? current.revision,
      },
    );
    if (!removed.ok) return refused(removed.error.code);
    return { kind: "done", outcome: { unbound: true } };
  },
});
