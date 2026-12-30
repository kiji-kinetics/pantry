import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { toolValue } from "./bake-support";
import { publishCafeMenu } from "./cafe-order-support";
import { chatDirect } from "./chat-journey-support";
import {
  chatThrough,
  replyToModel,
  type ChatScript,
  type ScriptedChat,
} from "./chat-script-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  agentKnowsTheEnd,
  allowWaitingOperation,
  decideOperation,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT_ID = "merchant_product_operations";
const ON_MENU = "Taro Milk Tea";
const NEW_NAME = "Yuzu financier";
const NEW_DESCRIPTION =
  "Brown butter and yuzu peel.\nBaked each morning, best on the same day.";

type Row = Readonly<{
  productId: string;
  title: string;
  variantTitle: string;
  description: string;
  revision: number;
  deleteBlock: string | null;
}>;

type Products = Readonly<{
  onSale: readonly Row[];
  archived: readonly string[];
}>;

it(
  "edits, archives and deletes a product from the page and through the chat agent, with the checks of the Products page",
  { timeout: 480_000 },
  productOperationsJourney,
);

async function productOperationsJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, reviewer: admin, viewer } = fixture;
  const staff = await joinMember(
    fixture.organisationId,
    "product-operations-staff",
    "operator",
  );
  await openDemoShop(owner, MERCHANT_ID);
  await publishCafeMenu(MERCHANT_ID);
  const scripts: Record<string, ChatScript> = {};
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0 };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, scripts),
    ),
  );

  const products = async (person: Member): Promise<Products> => {
    const read = await send(
      `${controlBase(fixture.organisationId)}/commerce/inventory`,
      person.session,
      "GET",
    );
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const onSale = new Map<string, Row>();
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (isRecord(value)) {
        if (
          typeof value.productId === "string" &&
          typeof value.productTitle === "string"
        )
          onSale.set(value.productId, {
            productId: value.productId,
            title: value.productTitle,
            variantTitle: String(value.variantTitle),
            description: String(value.description),
            revision: Number(value.productRevision),
            deleteBlock:
              typeof value.deleteBlock === "string" ? value.deleteBlock : null,
          });
        Object.values(value).forEach(visit);
      }
    };
    visit(read.body);
    const archived = (
      isRecord(read.body) && Array.isArray(read.body.archivedProducts)
        ? read.body.archivedProducts
        : []
    ).map((row: unknown) => (isRecord(row) ? String(row.productId) : ""));
    return { onSale: [...onSale.values()], archived };
  };
  const rowOf = async (productId: string): Promise<Row | undefined> =>
    (await products(staff)).onSale.find((row) => row.productId === productId);

  const first = await products(owner);
  const [tart, spare] = first.onSale.filter(
    (row) => row.deleteBlock === null && row.variantTitle === row.title,
  );
  const onMenu = first.onSale.find((row) => row.title === ON_MENU);
  if (tart === undefined || spare === undefined || onMenu === undefined)
    throw new Error("The demo shop does not have the products of the journey");
  expect(onMenu.deleteBlock).toBe("on_menu");
  const edit = (person: Member, fields: Record<string, unknown>) =>
    operate(fixture, person, "product.edit", {
      productId: tart.productId,
      title: null,
      description: null,
      expectedProductRevision: null,
      ...fields,
    });

  for (const person of [staff, viewer]) {
    const refusals = [
      await edit(person, { title: NEW_NAME }),
      await operate(fixture, person, "product.status_set", {
        productId: tart.productId,
        status: "archived",
        expectedProductRevision: null,
      }),
      await operate(fixture, person, "product.delete", {
        productId: spare.productId,
        expectedProductRevision: null,
      }),
    ];
    for (const refusal of refusals)
      expect(refusal.body).toMatchObject({
        error: "organisation_role_insufficient",
      });
  }
  expect(await rowOf(tart.productId)).toMatchObject({ title: tart.title });

  const renamed = await edit(owner, {
    title: NEW_NAME,
    expectedProductRevision: tart.revision,
  });
  expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
  expect(renamed.body).toMatchObject({
    outcome: { productId: tart.productId, changed: true },
  });
  const afterRename = await rowOf(tart.productId);
  expect(afterRename).toMatchObject({
    title: NEW_NAME,
    variantTitle: NEW_NAME,
    description: tart.description,
  });
  expect((await edit(owner, { title: NEW_NAME })).body).toMatchObject({
    outcome: { changed: false },
  });
  const stale = await edit(owner, {
    title: "Another name",
    expectedProductRevision: tart.revision,
  });
  const missing = await edit(owner, {
    title: "Another name",
    productId: "product_nobody_sells",
  });
  const empty = await edit(owner, {});
  const spaced = await edit(owner, { title: "Another name " });
  const refusals = {
    stale: [stale.status, isRecord(stale.body) ? stale.body.error : null],
    missing: [missing.status, isRecord(missing.body) ? missing.body.error : ""],
    empty: [empty.status, isRecord(empty.body) ? empty.body.error : null],
    spaced: [spaced.status, isRecord(spaced.body) ? spaced.body.error : null],
  };
  expect(refusals).toEqual({
    stale: [409, "product_changed"],
    missing: [404, "product_not_found"],
    empty: [422, "product_edit_invalid"],
    spaced: [422, "product_edit_invalid"],
  });
  expect(await rowOf(tart.productId)).toMatchObject({ title: NEW_NAME });

  scripts.DESCRIBE = {
    tool: "product_edit",
    args: {
      productId: tart.productId,
      title: null,
      description: NEW_DESCRIPTION,
      expectedProductRevision: null,
    },
    ask: { capabilityIds: ["commerce.product.change"], entityTypeReads: [] },
  };
  await chatThrough(fixture, owner, "GETREADY");
  const describeChat = await chatThrough(
    fixture,
    owner,
    "DESCRIBE",
    "Change the products of the shop",
  );
  expect(toolValue(journey.outputs.DESCRIBE ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "product.edit",
    facts: [
      { label: "Product", before: null, after: null },
      { label: "Description", before: null, after: null },
    ],
  });
  expect(journey.outputs.DESCRIBE).not.toContain("yuzu peel");
  expect(journey.outputs.DESCRIBE).not.toContain(NEW_NAME);
  const [describeCard] = await waitingOperations(fixture, owner);
  expect(describeCard).toMatchObject({
    operation: "product.edit",
    level: 2,
    facts: [
      { label: { en: "Product" }, after: NEW_NAME, written: true },
      {
        label: { en: "Description" },
        before: tart.description,
        after: NEW_DESCRIPTION,
        written: true,
      },
    ],
  });
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect(await rowOf(tart.productId)).toMatchObject({
    description: tart.description,
  });
  const described = await allowWaitingOperation(fixture, owner, describeChat);
  expect(described.status, JSON.stringify(described.body)).toBe(200);
  const afterDescription = await rowOf(tart.productId);
  expect(afterDescription).toMatchObject({
    title: NEW_NAME,
    description: NEW_DESCRIPTION,
  });

  scripts.ARCHIVE = {
    tool: "product_status_set",
    args: {
      productId: tart.productId,
      status: "archived",
      expectedProductRevision: null,
    },
  };
  const archiveChat = await chatDirect(fixture, owner, "ARCHIVE");
  expect(toolValue(journey.outputs.ARCHIVE ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "product.status_set",
    facts: [
      { label: "Product" },
      { label: "Status", before: "on sale", after: "archived" },
    ],
  });
  expect(await waitingOperations(fixture, staff)).toEqual([]);
  const [archiveCard] = await waitingOperations(fixture, admin);
  if (archiveCard === undefined) throw new Error("No card of the archive");
  expect(archiveCard).toMatchObject({ level: 3 });
  expect(
    (await decideOperation(fixture, staff, archiveCard, "allow")).status,
  ).not.toBe(200);
  expect((await products(staff)).archived).not.toContain(tart.productId);
  const archived = await decideOperation(fixture, admin, archiveCard, "allow");
  expect(archived.status, JSON.stringify(archived.body)).toBe(200);
  expect(archived.body).toMatchObject({
    outcome: { status: "archived", replaced: "active", changed: true },
  });
  await agentKnowsTheEnd(owner, archiveChat);
  const whileArchived = await products(staff);
  expect(whileArchived.archived).toContain(tart.productId);
  expect(whileArchived.onSale.map(({ productId }) => productId)).not.toContain(
    tart.productId,
  );
  const restored = await operate(fixture, owner, "product.status_set", {
    productId: tart.productId,
    status: "active",
    expectedProductRevision: null,
  });
  expect(restored.body).toMatchObject({
    outcome: { status: "active", replaced: "archived", changed: true },
  });
  expect(await rowOf(tart.productId)).toMatchObject({
    title: NEW_NAME,
    description: NEW_DESCRIPTION,
  });

  const kept = await operate(fixture, owner, "product.delete", {
    productId: onMenu.productId,
    expectedProductRevision: null,
  });
  expect(kept).toMatchObject({
    status: 409,
    body: { error: "product_refused", detail: { reason: "on_menu" } },
  });
  scripts.DELETEMENU = {
    tool: "product_delete",
    args: { productId: onMenu.productId, expectedProductRevision: null },
  };
  await chatDirect(fixture, owner, "DELETEMENU");
  expect(journey.outputs.DELETEMENU).toContain("on_menu");
  expect(journey.outputs.DELETEMENU).not.toContain("operation_staged");
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  expect(await rowOf(onMenu.productId)).toMatchObject({ title: ON_MENU });
  const deleted = await operate(fixture, owner, "product.delete", {
    productId: spare.productId,
    expectedProductRevision: spare.revision,
  });
  expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
  const afterDelete = await products(staff);
  expect([
    ...afterDelete.onSale.map((row) => row.productId),
    ...afterDelete.archived,
  ]).not.toContain(spare.productId);
  const gone = await operate(fixture, owner, "product.delete", {
    productId: spare.productId,
    expectedProductRevision: null,
  });
  expect(gone.body).toMatchObject({ error: "product_not_found" });

  const lines = {
    page: await activityCounts(fixture, "page"),
    agent: await activityCounts(fixture, "agent"),
  };
  expect(lines.agent).toEqual(
    expect.arrayContaining([
      { operation: "product.edit", status: "done", n: 1 },
      { operation: "product.status_set", status: "done", n: 1 },
    ]),
  );
  expect(lines.page).toEqual(
    expect.arrayContaining([
      { operation: "product.delete", status: "done", n: 1 },
      { operation: "product.edit", status: "done", n: 2 },
      { operation: "product.status_set", status: "done", n: 1 },
    ]),
  );

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/operations/product-operations.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          product: { before: tart, afterRename, afterDescription },
          refusals,
          cards: { describe: describeCard, archive: archiveCard },
          archive: archived.body,
          restore: restored.body,
          keptOnTheMenu: kept.body,
          deleted: deleted.body,
          lines,
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}
