import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it, type TestContext } from "vitest";
import {
  COLLABORATION_POINTER_ANCHOR_QUERY,
  createPresenceProtocol,
} from "@kiji-kinetics/collaboration";
import {
  RECIPE_SHEET_ROOM_SPEC,
  type RecipeSheetEvent,
  type RecipeSheetSelection,
} from "@kiji-kinetics/area-kitchen-contract/ui/recipe-sheet-room";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  parseRecipeCollection,
  recipeSaveInput,
  type CostsSheetWrite,
  type RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";

import {
  commerceClient,
  commerceHeaders,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import { runArmedAlarm } from "./durable-object-alarm-support";
import {
  closeSocket,
  dueSocketSweepNow,
  openSocket,
} from "./hibernatable-socket-support";
import { operate } from "./operation-support";
import { fixtureDatabase } from "./organisation-database";
import {
  changedRows,
  PresencePage,
  readSocketSweep,
  socketStatus,
} from "./presence-room-support";
import { WriteMeter } from "./write-meter";

const PROTOCOL = createPresenceProtocol<RecipeSheetSelection, RecipeSheetEvent>(
  RECIPE_SHEET_ROOM_SPEC,
);

type RecipePage = PresencePage<RecipeSheetSelection, RecipeSheetEvent>;
type Person = Awaited<ReturnType<typeof commerceClient>>;

it(
  "shows the people of the Recipes page to each other, tells each open page of each new revision with its saver and no content, refuses a person of another shop, and writes only its sweep row",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const owner = await commerceClient(
      `recipe-room-owner-${crypto.randomUUID()}`,
    );
    const cook = await commerceClient(
      `recipe-room-cook-${crypto.randomUUID()}`,
    );
    const viewer = await commerceClient(
      `recipe-room-viewer-${crypto.randomUUID()}`,
    );
    const stranger = await commerceClient(
      `recipe-room-stranger-${crypto.randomUUID()}`,
    );
    const organisationId = await commerceWorkspace(owner, "Recipe room");
    const stub = await requireActiveOrganisationActor({
      env,
      organisationId: organisationIdOf(organisationId),
      now: Date.now(),
    });
    await stub.ensureOrganisation({
      organisationId: organisationIdOf(organisationId),
      name: "Recipe room",
      plan: "beta",
      status: "active",
      createdAt: Date.now(),
    });
    const merchantId = `merchant_recipe_room_${crypto.randomUUID()}`;
    await connectCommerceFixture(
      organisationId,
      owner.identity.userId,
      merchantId,
    );
    await grant(organisationId, cook, "recipe_room_cook", "operator");
    await grant(organisationId, viewer, "recipe_room_viewer", "viewer");
    const native = new CommerceAdminClient({
      baseUrl: "http://commerce.test",
      serviceToken: "commerce-e2e-token",
      fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
    });
    const seeded = await native.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: organisationId,
      merchantId,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    });
    expect(seeded.ok).toBe(true);
    const initial = await readRecipes(organisationId, owner);
    const recipe = initial.recipes.find(
      (candidate) =>
        candidate.lifecycle.state === "active" && candidate.inputs.length > 1,
    );
    const input = recipe?.inputs[0];
    if (recipe === undefined || input === undefined)
      throw new Error("The demo shop has no recipe with two inputs");
    const cell = `${recipe.recipeId}:${input.inventoryItemId}:quantity`;

    const url = `https://localhost/v1/control/organisations/${organisationId}/commerce/recipes/socket?${COLLABORATION_POINTER_ANCHOR_QUERY}=1`;

    const refused = await socketStatus(url, stranger.session);
    expect(refused).not.toBe(101);

    const meter = new WriteMeter();
    const pages: RecipePage[] = [];
    const opened = await meter.during(async () => {
      for (const person of [owner, cook, viewer])
        pages.push(
          new PresencePage(await openSocket(url, person.session), PROTOCOL),
        );
      for (const page of pages) page.join();
      for (const page of pages)
        await expect.poll(() => page.participants.length).toBe(3);
    });
    const [ownerOn, cookOn, viewerOn] = pages;
    if (ownerOn === undefined || cookOn === undefined || viewerOn === undefined)
      throw new Error("The pages did not open");
    expect([ownerOn.access, cookOn.access, viewerOn.access]).toEqual([
      "edit",
      "edit",
      "read",
    ]);

    const presence = await meter.during(async () => {
      cookOn.select({ sheet: recipe.recipeId, cellKey: cell });
      ownerOn.point(0.4, 0.5, cell);
      await expect
        .poll(() => ownerOn.other(cookOn.sessionId)?.selection)
        .toEqual({ sheet: recipe.recipeId, cellKey: cell });
      await expect
        .poll(() => viewerOn.other(cookOn.sessionId)?.selection)
        .toEqual({ sheet: recipe.recipeId, cellKey: cell });
      await expect
        .poll(() => cookOn.other(ownerOn.sessionId)?.pointer)
        .toMatchObject({ position: { x: 0.4, y: 0.5 }, anchor: cell });
    });
    expect(changedRows(presence)).toEqual({});

    const saveMore = (person: Person, more: number) =>
      operate(
        { organisationId },
        person,
        "recipe.save",
        recipeSaveInput({
          expectedRecipeRevision: recipe.revision,
          recipe: {
            recipeId: recipe.recipeId,
            name: recipe.name,
            inputs: recipe.inputs.map((line, index) =>
              index === 0
                ? {
                    ...line,
                    quantity: {
                      ...line.quantity,
                      amount: line.quantity.amount + more,
                    },
                  }
                : line,
            ),
            output: recipe.output,
          },
        }),
      );
    const saved = await saveMore(owner, 1);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const fromRecipes: RecipeSheetEvent = {
      kind: "changed",
      recipeId: recipe.recipeId,
      by: owner.identity.userId,
    };
    for (const page of pages)
      await expect.poll(() => page.events).toEqual([fromRecipes]);

    const late = await saveMore(cook, 3);
    expect(late).toMatchObject({
      status: 409,
      body: { error: "recipe_changed" },
    });

    const afterEdit = await readRecipes(organisationId, owner);
    const current = afterEdit.recipes.find(
      (candidate) => candidate.recipeId === recipe.recipeId,
    );
    if (current === undefined) throw new Error("The recipe went away");
    const costsSave: CostsSheetWrite = {
      kind: "save_sheet",
      merchantRevision: afterEdit.merchantRevision,
      requestedAt: new Date().toISOString(),
      planWrite: null,
      priceWrites: [],
      supplyWrites: [],
      recipeWrites: [
        {
          recipeId: current.recipeId,
          expectedRecipeRevision: current.revision,
          inputs: [
            {
              inventoryItemId: input.inventoryItemId,
              quantity: {
                ...input.quantity,
                amount: input.quantity.amount + 2,
              },
            },
          ],
        },
      ],
    };
    const fromCosts = await send(organisationId, cook, "costs", costsSave);
    expect(fromCosts.status, await fromCosts.clone().text()).toBe(200);
    const byCook: RecipeSheetEvent = {
      kind: "changed",
      recipeId: recipe.recipeId,
      by: cook.identity.userId,
    };
    for (const page of pages)
      await expect.poll(() => page.events).toEqual([fromRecipes, byCook]);
    expect(viewerOn.events).toHaveLength(2);

    const frames = pages.flatMap((page) => page.frames).join("\n");
    expect(frames).not.toContain(recipe.name);
    expect(frames).not.toContain(`"amount"`);

    for (const page of pages) await closeSocket(page.socket);
    await runInDurableObject(stub, dueSocketSweepNow);
    await runArmedAlarm(stub);
    await expect(runInDurableObject(stub, readSocketSweep)).resolves.toBeNull();

    const evidence = {
      strangerStatus: refused,
      access: {
        owner: ownerOn.access,
        cook: cookOn.access,
        viewer: viewerOn.access,
      },
      rowsOfOpen: changedRows(opened),
      rowsOfPresence: changedRows(presence),
      lateSave: late.status,
      eventsToViewer: viewerOn.events,
    };
    expect(Object.keys(evidence.rowsOfOpen)).toEqual(["rows ORGANISATION"]);
    expect(evidence.rowsOfOpen["rows ORGANISATION"]).toBeLessThanOrEqual(3 * 2);
    Object.assign(task.meta, { recipeSheetRoom: evidence });
    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-111/recipe-sheet-room.json",
      { method: "PUT", body: JSON.stringify(evidence) },
    );
    expect(written.status).toBe(200);
  },
);

async function grant(
  organisationId: string,
  person: Person,
  personId: string,
  role: "operator" | "viewer",
): Promise<void> {
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisationId, personId, personId),
    fixtureDatabase()
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, ?, 'active', ?, NULL)",
      )
      .bind(organisationId, person.identity.userId, personId, role, Date.now()),
  ]);
}

function send(
  organisationId: string,
  person: Person,
  resource: "recipes" | "costs",
  body?: unknown,
): Promise<Response> {
  const headers = commerceHeaders(person.session);
  headers.set("idempotency-key", crypto.randomUUID());
  return exports.default.fetch(
    `https://localhost/v1/control/organisations/${organisationId}/commerce/${resource}`,
    {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
}

async function readRecipes(
  organisationId: string,
  person: Person,
): Promise<RecipeCollection> {
  const response = await send(organisationId, person, "recipes");
  expect(response.status, await response.clone().text()).toBe(200);
  return parseRecipeCollection(await response.json());
}

function organisationIdOf(raw: string) {
  const parsed = parseOrganisationId(raw);
  if (!parsed.ok) throw new Error("The workspace has no organisation id");
  return parsed.value;
}
