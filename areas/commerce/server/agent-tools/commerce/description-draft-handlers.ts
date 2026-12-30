import type {
  DraftAgentReadArgs,
  DraftAgentSnapshot,
} from "../../actors/product-description-draft";
import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { OrganisationDescriptionDraftThreadRpc } from "../../actors/product-description-draft";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import { DescriptionDraftRequestError } from "./services";
import { parseCommerceGraphQuery } from "../../entity-plane/routes";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import { CommerceReadRequestError } from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import { prepareCommerceReadForEmbeddedHarness } from "./handlers";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  admitCommerceReadObservation,
  prepareSharedCommerceObservation,
  selectInternalQuerySourceGrant,
} from "./read-support";

/**
 * A draft tool reads its product under a product read grant. When no grant
 * admits the read, a permission request may ask for that grant.
 */
function requestableProductRead(error: unknown): never {
  if (
    error instanceof CommerceReadRequestError &&
    error.failure.code === "commerce_context_authority_denied"
  ) {
    throw new CommerceReadRequestError(error.failure, "product");
  }
  throw error;
}

function selectDescriptionDraftSourceGrant(
  lease: HarnessTurnLease,
  productId: string,
  input: Readonly<{
    organisationId: string;
    merchantId: string;
    grants: readonly AccessGrant[];
    now: string;
  }>,
) {
  return selectInternalQuerySourceGrant(
    lease,
    parseCommerceGraphQuery({
      kind: "entity_by_ref",
      reference: { origin: "system", typeId: "product", entityId: productId },
      traversal: { maxDepth: 0, resultLimit: 1 },
      filter: null,
    }),
    input,
  );
}

export async function readProductDescriptionDraftForEmbeddedHarness(
  context: SessionToolContext,
  args: DraftAgentReadArgs,
): Promise<DraftAgentSnapshot> {
  const { env, storage, execution, lease, assignment } = context;
  const organisationId = execution.scope.organisationId;
  const request = {
    productId:
      args.productId ??
      (await connectedDraftProduct(env, execution, lease, assignment)),
  };
  const source = await prepareCommerceReadForEmbeddedHarness(
    env,
    execution,
    lease,
    assignment,
    selectDescriptionDraftSourceGrant.bind(null, lease, request.productId),
    "description draft",
  ).catch(requestableProductRead);
  const prepared = await prepareSharedCommerceObservation(source);
  const organisation = await requireActiveOrganisationActorAtPlacement({
    env,
    organisationId,
    placement: execution.scope.placement,
    now: Date.now(),
  });
  await requireSessionExecution(execution, lease);
  const result = await organisation.readProductDescriptionDraft({
    organisationId,
    request,
  });
  if (!result.ok) {
    throw draftReadFailure(request.productId, result.error.code);
  }
  await admitCommerceReadObservation(
    storage,
    lease,
    prepared,
    result.value,
    result.value.product.revision,
    "description draft",
  );
  return result.value;
}

/**
 * The product of the description draft that an owner connected to this
 * turn's Slack thread. The model may correct each refusal.
 */
async function connectedDraftProduct(
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
): Promise<string> {
  const organisationId = execution.scope.organisationId;
  const organisation = await requireActiveOrganisationActorAtPlacement<
    PlacedActorRpc & OrganisationDescriptionDraftThreadRpc
  >({
    env,
    organisationId,
    placement: execution.scope.placement,
    now: Date.now(),
  });
  await requireSessionExecution(execution, lease);
  const products = await organisation.readConnectedProductDescriptionDrafts({
    organisationId,
    caseId: assignment.caseId,
  });
  if (products === null) {
    throw new Error("Connected description drafts are unavailable");
  }
  const [only, ...others] = products;
  if (only === undefined) {
    throw new DescriptionDraftRequestError(
      "This conversation is not connected to a product description draft. Ask which product to use, or an owner or admin connects this Slack thread on the product page.",
    );
  }
  if (others.length > 0) {
    throw new DescriptionDraftRequestError(
      "This thread is connected to the drafts of several products. Ask which product to use, then pass its productId.",
    );
  }
  return only;
}

/** A refusal the model can correct, or the generic failure. */
function draftReadFailure(productId: string, code: string): Error {
  return code === "product_not_found"
    ? new DescriptionDraftRequestError(
        `No product has the id ${productId}. Use the shop's plain product id, without a "commerce:" prefix, or pass productId null to read the draft connected to this Slack thread.`,
      )
    : new Error(`Description draft unavailable: ${code}`);
}
