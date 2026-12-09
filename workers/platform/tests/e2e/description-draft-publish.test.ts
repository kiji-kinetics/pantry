import { env, exports } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import { commerceHeaders } from "./commerce-support";
import { propose } from "./commerce-propose-support";
import {
  MERCHANT,
  PRODUCT,
  approveAndExecuteAsOwner,
  installEffectAuthority,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    descriptionDraftPublish?: Record<string, unknown>;
  }
}

const REVIEWED = "Six cookies, baked each morning with sesame from Kagoshima.";

/**
 * Refactor 19 step 4. The owner opens the description draft of the cookie
 * box, sends the reviewed text for approval, approves it and runs it. The
 * draft page reads the product from Commerce, so it shows the new revision
 * and the new text at once, with no run of Pantry's feed reader between. The
 * product's history, as the record page asks for it by the engine's id,
 * shows the proposal, its approval and the change in Commerce's own events.
 */
it(
  "shows the published description on the draft page and in the product's history at once, from Commerce",
  { timeout: 180_000 },
  draftPublishJourney,
);

async function draftPublishJourney({ task }: TestContext): Promise<void> {
  const fixture = await installSlackActorFixture();
  const session = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "price",
  );

  // 1. The draft page reads the product as Commerce has it.
  const before = await draftSource(session);
  expect(before).toEqual({
    productId: PRODUCT,
    title: "Cookie box",
    description: "Six assorted cookies.",
    revision: 1,
  });

  // 2. The owner sends the reviewed text, approves it and runs it.
  const productId = commerceCanonicalResourceId(MERCHANT, PRODUCT);
  const proposed = await propose(
    session,
    {
      kind: "update_product_description",
      productId,
      productRevision: before.revision,
      description: REVIEWED,
    },
    "draft-publish",
  );
  expect(proposed.status, JSON.stringify(proposed.body)).toBe(200);
  const nonce = actionNonce(proposed.body);
  await approveAndExecuteAsOwner(session, nonce, "draft-publish");

  // 3. With no feed run, the draft page shows the published revision.
  const after = await draftSource(session);
  expect(after).toEqual({ ...before, description: REVIEWED, revision: 2 });

  // 4. The product's history holds the proposal, its approval and
  //    Commerce's event of the change.
  const history = await productHistory(session, PRODUCT);
  const change = history.find(
    (event) => event.kind === "commerce_event" && event.revision === 2,
  );
  expect(change, JSON.stringify(history)).toBeDefined();
  const kinds = history.map((event) => event.kind);
  expect(kinds, JSON.stringify(history)).toEqual(
    expect.arrayContaining(["proposal", "approval", "action_ledger"]),
  );
  expect(
    history.filter((event) => event.kind === "proposal"),
    JSON.stringify(history),
  ).toHaveLength(1);

  task.meta.descriptionDraftPublish = {
    before,
    after,
    historyKinds: kinds,
    commerceEvent: change,
  };
  await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/commerce/description-draft-publish.json",
    { method: "PUT", body: JSON.stringify(task.meta.descriptionDraftPublish) },
  );
}

/** The product as the draft page reads it. */
async function draftSource(session: IssuedControlSession): Promise<
  Readonly<{
    productId: string;
    title: string;
    description: string;
    revision: number;
  }>
> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce/products/${PRODUCT}/description-draft`,
    { headers: commerceHeaders(session) },
  );
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  if (!isRecord(body) || !isRecord(body.product))
    throw new Error(`No draft source: ${JSON.stringify(body)}`);
  const { productId, title, description, revision } = body.product;
  if (
    typeof productId !== "string" ||
    typeof title !== "string" ||
    typeof description !== "string" ||
    typeof revision !== "number"
  )
    throw new Error(`Invalid draft source: ${JSON.stringify(body)}`);
  return { productId, title, description, revision };
}

function actionNonce(body: unknown): string {
  if (
    isRecord(body) &&
    isRecord(body.action) &&
    isRecord(body.action.nonce) &&
    typeof body.action.nonce.value === "string"
  )
    return body.action.nonce.value;
  throw new Error(`No action nonce: ${JSON.stringify(body)}`);
}

/** The product's history, as the record page reads it. */
async function productHistory(
  session: IssuedControlSession,
  entityId: string,
): Promise<readonly Record<string, unknown>[]> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce/graph/activity`,
    {
      method: "POST",
      headers: commerceHeaders(session),
      body: JSON.stringify({
        resource: {
          kind: "entity",
          reference: { origin: "system", typeId: "product", entityId },
        },
        limit: 50,
      }),
    },
  );
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  const events =
    isRecord(body) &&
    isRecord(body.activity) &&
    Array.isArray(body.activity.events)
      ? body.activity.events
      : isRecord(body) && Array.isArray(body.events)
        ? body.events
        : null;
  if (events === null) throw new Error(`No history: ${JSON.stringify(body)}`);
  return events.filter(isRecord);
}
