import { env, exports } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it, type TestContext } from "vitest";
import {
  parseRecipeCollection,
  type RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import {
  parseListEntryReadRequest,
  CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";

import {
  ask,
  lastCalledTool,
  pausedRequest,
  resumeChat,
} from "./chat-permission-support";
import { commerceHeaders } from "./commerce-support";
import { readPortalCosts } from "./costs-support";
import {
  installMemoryFixture,
  joinMember,
  postJson,
  type MemoryFixture,
} from "./memory-support";
import { raiseLabel } from "./held-exit-support";
import { writeArtifact } from "./bake-support";
import { network } from "./network";
import { allowAsPortal } from "./permission-request-support";
import { answeringApprovalFollowUps } from "./pi-sdk-effect-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";
import {
  chatDirect,
  finished,
  messageWord,
  startChat,
} from "./chat-journey-support";
import {
  activityCounts,
  allowWaitingOperation,
  grantOwnerPurchasing,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

declare module "vitest" {
  interface TaskMeta {
    chatAgentRecipesSuppliers?: Record<string, unknown>;
  }
}

const MERCHANT_ID = "merchant_chat_recipes";

type Script = Readonly<{
  tool: string;
  args: () => Record<string, unknown>;
  ask?: Readonly<{ capabilityIds: readonly string[] }>;
  outsideText?: true;
}>;

type RecipeArgs = Readonly<{
  recipeId: string | null;
  expectedRecipeRevision: number | null;
  name: string;
  inputs: readonly unknown[];
  output: Record<string, unknown>;
  method:
    | readonly Readonly<{
        text: string;
        detail: string | null;
        flavour: string | null;
        minutes: number | null;
        waiting: boolean | null;
      }>[]
    | null;
  flavour: Readonly<{
    baseRecipeId: string | null;
    name: string | null;
    setName: string | null;
  }> | null;
}>;

type Journey = {
  readonly outputs: Record<string, string[]>;
  modelRequests: number;
  edit: RecipeArgs | null;
  stale: RecipeArgs | null;
  added: RecipeArgs | null;
  wrongUnit: RecipeArgs | null;
  afterOutsideText: RecipeArgs | null;
  cost: Record<string, unknown> | null;
  readOutsideText: () => Promise<void>;
  itemId: string;
};

function supplier(
  displayName: string,
  itemId: string,
): Record<string, unknown> {
  return {
    displayName,
    legalName: `${displayName} KK`,
    countryCode: "JP",
    contactName: "Sato",
    email: "orders@kyoto-mill.example.test",
    phone: null,
    leadTimeDays: 4,
    minimumOrderQuantity: "2.5",
    minimumOrderUnit: "bag",
    purchasingNotes: null,
    inventoryItemIds: [itemId],
    invoiceRegistrationNumber: "t1111-2222-33334",
  };
}

function scripts(journey: Journey): Readonly<Record<string, Script>> {
  const save = (args: () => RecipeArgs | null): (() => RecipeArgs) => {
    return () => {
      const value = args();
      if (value === null) throw new Error("The script has no recipe");
      return value;
    };
  };
  const create = (): Script => ({
    tool: "supplier_create",
    args: () => supplier("Kyoto Mill", journey.itemId),
    ask: { capabilityIds: ["commerce.supplier.create"] },
  });
  return {
    READRECIPES: { tool: "recipe_read", args: () => ({}) },
    SAVERECIPE: {
      tool: "recipe_save",
      args: save(() => journey.edit),
      ask: { capabilityIds: ["commerce.recipe.save"] },
    },
    STALERECIPE: { tool: "recipe_save", args: save(() => journey.stale) },
    WRONGUNIT: { tool: "recipe_save", args: save(() => journey.wrongUnit) },
    ADDRECIPE: { tool: "recipe_save", args: save(() => journey.added) },
    NOPURCHASING: create(),
    READSUPPLIERS: { tool: "supplier_read", args: () => ({}) },
    SETTNUMBER: {
      tool: "supplier_invoice_registration_set",
      args: () => ({
        supplierId: "kyoto-mill",
        invoiceRegistrationNumber:
          "\uff34\uff19\uff18\uff17\uff16\uff0d\uff15\uff14\uff13\uff12\uff0d\uff11\uff10\uff19\uff18\uff17",
      }),
    },
    BADTNUMBER: {
      tool: "supplier_invoice_registration_set",
      args: () => ({
        supplierId: "kyoto-mill",
        invoiceRegistrationNumber: "1234567890123",
      }),
    },
    ADDSUPPLIER: create(),
    SUPPLIERAGAIN: create(),
    STACKEDNAME: {
      tool: "supplier_create",
      args: () => supplier(`K${"\u0301".repeat(400)}`, journey.itemId),
    },
    LATERCOST: {
      tool: "supply_cost_save",
      args: () => {
        if (journey.cost === null) throw new Error("The script has no cost");
        return journey.cost;
      },
    },
    LATERRECIPE: {
      tool: "recipe_save",
      args: save(() => journey.afterOutsideText),
    },
    OUTSIDETEXT: { tool: "recipe_read", args: () => ({}), outsideText: true },
  };
}

it(
  "lets the Portal chat agent change recipes and suppliers with the person's checks, prompts and receipts, and refuses a stale edit",
  { timeout: 480_000 },
  async ({ task }: TestContext): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, paths } = fixture;
    await openDemoShop(author, MERCHANT_ID);
    const journey: Journey = {
      outputs: {},
      modelRequests: 0,
      edit: null,
      stale: null,
      added: null,
      wrongUnit: null,
      afterOutsideText: null,
      cost: null,
      readOutsideText: () =>
        raiseLabel(
          {
            owner: {
              kind: "organisation",
              organisationId: author.organisationId,
            },
            readers: [{ kind: "person", personId: author.personId }],
          },
          "outside",
          author.organisationId,
        ),
      itemId: "",
    };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(replyToModel.bind(null, journey)),
      ),
    );
    const evidence: Record<string, unknown> = {};

    const library = async (): Promise<RecipeCollection> => {
      const read = await postJson(
        author,
        `${paths.organisation}/commerce/recipes`,
        null,
      );
      expect(read.status).toBe(200);
      return parseRecipeCollection(read.body);
    };
    const lastOutput = (word: string): string => {
      const output = journey.outputs[word]?.at(-1);
      if (output === undefined) throw new Error(`No output for ${word}`);
      return output;
    };

    await chatThrough(fixture, "GETREADY", {});

    await chatDirect(fixture, author, "READRECIPES");
    const before = await library();
    const source = before.recipes.find(
      (recipe) => recipe.output.kind === "stocked" && recipe.inputs.length > 0,
    );
    if (source === undefined || source.output.kind !== "stocked")
      throw new Error("The shop has no stocked recipe");
    const read = lastOutput("READRECIPES");
    expect(read).toContain(source.recipeId);
    expect(read).toContain(source.name);
    const firstInput = source.inputs[0];
    if (firstInput === undefined) throw new Error("No ingredient");
    const item = before.items.find(
      (candidate) => candidate.id === firstInput.inventoryItemId,
    );
    if (item === undefined) throw new Error("No ingredient item");
    expect(read).toContain(item.name);
    journey.itemId = item.id;

    const doubled = {
      ...firstInput,
      quantity: {
        ...firstInput.quantity,
        amount: firstInput.quantity.amount * 2,
      },
    };
    const output = {
      kind: "stocked",
      inventoryItemId: source.output.inventoryItemId,
      yieldQuantity: source.output.yieldQuantity,
    };
    journey.edit = {
      recipeId: source.recipeId,
      expectedRecipeRevision: source.revision,
      name: `${source.name} (double)`,
      inputs: [doubled, ...source.inputs.slice(1)],
      output,
      method: [
        {
          text: "Preheat the oven.",
          detail: "170 °C fan",
          flavour: null,
          minutes: 15,
          waiting: true,
        },
        {
          text: `Weigh @{${firstInput.inventoryItemId}} twice.`,
          detail: null,
          flavour: source.recipeId,
          minutes: null,
          waiting: null,
        },
      ],
      flavour: {
        baseRecipeId: source.recipeId,
        name: "Double",
        setName: source.name,
      },
    };
    const { chat: saveChat } = await chatThrough(fixture, "SAVERECIPE", {
      action: "Create and edit recipes",
    });
    expect(lastOutput("SAVERECIPE")).toContain("operation_staged");
    expect(
      (await library()).recipes.find(
        (recipe) => recipe.recipeId === source.recipeId,
      )?.revision,
    ).toBe(source.revision);
    const saved = await allowWaitingOperation(fixture, author, saveChat);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({
      outcome: { recipeId: source.recipeId, revision: source.revision + 1 },
    });
    const edited = (await library()).recipes.find(
      (recipe) => recipe.recipeId === source.recipeId,
    );
    expect(edited).toMatchObject({
      revision: source.revision + 1,
      name: `${source.name} (double)`,
    });
    expect(edited?.inputs[0]?.quantity.amount).toBe(
      firstInput.quantity.amount * 2,
    );
    expect(edited?.method).toEqual([
      {
        text: "Preheat the oven.",
        detail: "170 °C fan",
        minutes: 15,
        waiting: true,
      },
      {
        text: `Weigh @{${firstInput.inventoryItemId}} twice.`,
        flavour: source.recipeId,
      },
    ]);
    expect(edited?.flavour).toEqual({
      baseRecipeId: source.recipeId,
      name: "Double",
      setName: source.name,
    });

    journey.stale = { ...journey.edit, name: `${source.name} (stale)` };
    await chatDirect(fixture, author, "STALERECIPE");
    const stale = lastOutput("STALERECIPE");
    expect(stale).toContain("That recipe changed after you read it");
    expect(await waitingOperations(fixture, author)).toEqual([]);
    const afterStale = await library();
    expect(
      afterStale.recipes.find((recipe) => recipe.recipeId === source.recipeId)
        ?.revision,
    ).toBe(source.revision + 1);
    expect(
      afterStale.recipes.find((recipe) => recipe.recipeId === source.recipeId)
        ?.name,
    ).toBe(`${source.name} (double)`);

    journey.wrongUnit = {
      ...journey.edit,
      expectedRecipeRevision: source.revision + 1,
      inputs: [
        {
          ...firstInput,
          quantity: {
            ...firstInput.quantity,
            unit: firstInput.quantity.unit === "each" ? "gram" : "each",
          },
        },
      ],
    };
    const unitChat = await chatDirect(fixture, author, "WRONGUNIT");
    const wrongUnit = await allowWaitingOperation(fixture, author, unitChat);
    expect(wrongUnit.status).toBe(422);
    expect(JSON.stringify(wrongUnit.body)).toContain(
      "resource_relationship_invalid",
    );
    expect(
      (await library()).recipes.find(
        (recipe) => recipe.recipeId === source.recipeId,
      )?.revision,
    ).toBe(source.revision + 1);

    journey.added = {
      recipeId: null,
      expectedRecipeRevision: null,
      name: "Agent madeleines",
      inputs: [firstInput],
      output: { kind: "immediate", inventoryItemId: null, yieldQuantity: null },
      method: null,
      flavour: null,
    };
    const addChat = await chatDirect(fixture, author, "ADDRECIPE");
    const addedAnswer = await allowWaitingOperation(fixture, author, addChat);
    expect(addedAnswer.status, JSON.stringify(addedAnswer.body)).toBe(200);
    const added = (await library()).recipes.find(
      (recipe) => recipe.name === "Agent madeleines",
    );
    expect(added).toMatchObject({ revision: 1, output: { kind: "immediate" } });
    expect(addedAnswer.body).toMatchObject({
      outcome: { recipeId: added?.recipeId, revision: 1 },
    });

    evidence.recipeActivity = await activityCounts(fixture, "agent");
    expect(evidence.recipeActivity).toEqual([
      { operation: "recipe.save", status: "done", n: 2 },
      { operation: "recipe.save", status: "failed", n: 2 },
    ]);

    await grantOwnerPurchasing(author);
    const supplierAsk = await chatThrough(fixture, "NOPURCHASING", {
      action: "Read suppliers and add suppliers",
    });
    evidence.supplierAskAction = supplierAsk.action;
    expect(lastOutput("NOPURCHASING")).toContain("Activate purchasing");
    expect(lastOutput("NOPURCHASING")).toContain("Nothing changed");
    expect(await waitingOperations(fixture, author)).toEqual([]);

    await personPosts(fixture, "operations/purchasing.activate", { input: {} });
    const acceptanceMill = {
      ...supplier("Acceptance Mill", item.id),
      contactName: "Ito",
      email: "mill@example.test",
      leadTimeDays: 3,
      minimumOrderQuantity: "1",
      invoiceRegistrationNumber: null,
    };
    const pageKey = crypto.randomUUID();
    const onPage = await operate(
      fixture,
      author,
      "supplier.create",
      acceptanceMill,
      pageKey,
    );
    expect(onPage.status, JSON.stringify(onPage.body)).toBe(200);
    expect(onPage.body).toMatchObject({
      outcome: { supplierId: "acceptance-mill" },
    });
    expect(
      (
        await operate(
          fixture,
          author,
          "supplier.create",
          acceptanceMill,
          pageKey,
        )
      ).body,
    ).toEqual(onPage.body);
    const secondPress = await operate(
      fixture,
      author,
      "supplier.create",
      acceptanceMill,
    );
    expect(secondPress.status, JSON.stringify(secondPress.body)).toBe(409);
    const japanese = await operate(fixture, author, "supplier.create", {
      ...acceptanceMill,
      displayName: "山田製粉",
      legalName: "山田製粉株式会社",
      email: null,
    });
    expect(japanese.status, JSON.stringify(japanese.body)).toBe(200);
    expect(japanese.body).toMatchObject({
      outcome: { supplierId: expect.stringMatching(/^supplier-[0-9a-f]{8}$/u) },
    });
    const viewerAdds = await operate(
      fixture,
      fixture.viewer,
      "supplier.create",
      { ...acceptanceMill, displayName: "Viewer Mill" },
    );
    expect(viewerAdds.status).toBeGreaterThanOrEqual(403);
    expect(viewerAdds.status).toBeLessThanOrEqual(404);
    const setOnPage = (
      person: Pick<MemoryFixture["author"], "session">,
      invoiceRegistrationNumber: string | null,
    ) =>
      operate(fixture, person, "supplier.invoice_registration_set", {
        supplierId: "acceptance-mill",
        invoiceRegistrationNumber,
      });
    const withoutT = await setOnPage(author, "1234567890123");
    expect(withoutT.status).toBe(422);
    expect(withoutT.body).toMatchObject({
      ok: false,
      error: "invoice_registration_number_invalid",
    });
    const operator = await joinMember(
      fixture.organisationId,
      "suppliers-operator",
      "operator",
    );
    const operatorSets = await setOnPage(operator, "T1234567890123");
    expect(operatorSets.status).toBeGreaterThanOrEqual(403);
    expect(operatorSets.status).toBeLessThanOrEqual(404);
    expect((await setOnPage(author, "T 1234 5678 90123")).body).toMatchObject({
      outcome: {
        supplierId: "acceptance-mill",
        invoiceRegistrationNumber: "T1234567890123",
        replaced: null,
        changed: true,
      },
    });
    await chatDirect(fixture, fixture.author, "READSUPPLIERS");
    const suppliers = lastOutput("READSUPPLIERS");
    expect(suppliers).toContain("acceptance-mill");
    expect(suppliers).toContain("Acceptance Mill");
    expect(suppliers).toContain("mill@example.test");
    expect(suppliers).toContain("T1234567890123");
    expect((await setOnPage(author, null)).body).toMatchObject({
      outcome: {
        invoiceRegistrationNumber: null,
        replaced: "T1234567890123",
        changed: true,
      },
    });
    expect(tNumberOf(await directoryEntry("supplier:acceptance-mill"))).toBe(
      null,
    );

    const supplierChat = await chatDirect(
      fixture,
      fixture.author,
      "ADDSUPPLIER",
    );
    expect(lastOutput("ADDSUPPLIER")).toContain("operation_staged");
    const [supplierCard] = await waitingOperations(fixture, author);
    evidence.supplierCard = supplierCard?.facts;
    expect(supplierCard).toMatchObject({
      operation: "supplier.create",
      level: 2,
    });
    expect(supplierCard?.facts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ after: "Kyoto Mill", written: true }),
        expect.objectContaining({
          after: "orders@kyoto-mill.example.test",
          written: true,
        }),
        expect.objectContaining({ after: { en: "4 days", ja: "4日" } }),
        expect.objectContaining({ after: item.name, written: true }),
        expect.objectContaining({ after: "T1111222233334" }),
      ]),
    );
    expect(await directoryHas("supplier:kyoto-mill")).toBe(false);
    const addedSupplier = await allowWaitingOperation(
      fixture,
      author,
      supplierChat,
    );
    expect(addedSupplier.status, JSON.stringify(addedSupplier.body)).toBe(200);
    expect(addedSupplier.body).toMatchObject({
      outcome: { supplierId: "kyoto-mill" },
    });
    const entry = await directoryEntry("supplier:kyoto-mill");
    expect(
      entry.attributeValues.find(
        (attribute) => attribute.attributeId === "email",
      )?.value,
    ).toMatchObject({ value: "orders@kyoto-mill.example.test" });
    expect(tNumberOf(entry)).toBe("T1111222233334");

    const numberChat = await chatDirect(fixture, fixture.author, "SETTNUMBER");
    expect(lastOutput("SETTNUMBER")).toContain("operation_staged");
    expect((await waitingOperations(fixture, author))[0]?.facts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          before: "T1111222233334",
          after: "T9876543210987",
        }),
      ]),
    );
    const numberSet = await allowWaitingOperation(fixture, author, numberChat);
    expect(numberSet.body).toMatchObject({
      outcome: {
        supplierId: "kyoto-mill",
        invoiceRegistrationNumber: "T9876543210987",
        replaced: "T1111222233334",
        changed: true,
      },
    });
    expect(tNumberOf(await directoryEntry("supplier:kyoto-mill"))).toBe(
      "T9876543210987",
    );
    await chatDirect(fixture, fixture.author, "BADTNUMBER");
    expect(lastOutput("BADTNUMBER")).toContain("T and 13 digits");
    expect(await waitingOperations(fixture, author)).toEqual([]);
    expect(tNumberOf(await directoryEntry("supplier:kyoto-mill"))).toBe(
      "T9876543210987",
    );

    await chatDirect(fixture, fixture.author, "SUPPLIERAGAIN");
    expect(lastOutput("SUPPLIERAGAIN")).toContain(
      "already has a supplier with this name",
    );
    expect(await waitingOperations(fixture, author)).toEqual([]);

    await chatDirect(fixture, fixture.author, "STACKEDNAME");
    evidence.stackedNameOutput = lastOutput("STACKEDNAME");
    expect(lastOutput("STACKEDNAME")).toContain("Validation failed for tool");
    expect(lastOutput("STACKEDNAME")).toContain(
      "displayName: expected at most 200 characters",
    );
    expect(await waitingOperations(fixture, author)).toEqual([]);

    evidence.supplierActivity = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(evidence.supplierActivity).toEqual({
      page: [
        { operation: "purchasing.activate", status: "done", n: 1 },
        { operation: "supplier.create", status: "done", n: 2 },
        { operation: "supplier.create", status: "failed", n: 1 },
        {
          operation: "supplier.invoice_registration_set",
          status: "done",
          n: 2,
        },
      ],
      agent: [
        { operation: "recipe.save", status: "done", n: 2 },
        { operation: "recipe.save", status: "failed", n: 2 },
        { operation: "supplier.create", status: "done", n: 1 },
        { operation: "supplier.create", status: "failed", n: 2 },
        {
          operation: "supplier.invoice_registration_set",
          status: "done",
          n: 1,
        },
      ],
    });

    journey.afterOutsideText = { ...journey.added, name: "After outside text" };
    const marked = await startChat(fixture, fixture.author, "OUTSIDETEXT");
    await finished(author, marked);
    await ask(
      author,
      paths.chat,
      marked,
      fixture.route.model,
      "LATERRECIPE now.",
      "LATERRECIPE_first",
    );
    await expect
      .poll(() => journey.outputs.LATERRECIPE?.length ?? 0, {
        timeout: 60_000,
      })
      .toBe(1);
    await finished(author, marked);
    expect(lastOutput("LATERRECIPE")).toContain("operation_staged");
    const hasLaterRecipe = async (): Promise<boolean> =>
      (await library()).recipes.some(
        (recipe) => recipe.name === "After outside text",
      );
    expect(await hasLaterRecipe()).toBe(false);
    const afterOutside = await allowWaitingOperation(fixture, author, marked);
    expect(afterOutside.status, JSON.stringify(afterOutside.body)).toBe(200);
    expect(await hasLaterRecipe()).toBe(true);
    expect(await waitingOperations(fixture, author)).toEqual([]);

    const priced = async () =>
      (await readPortalCosts(author, paths.organisation)).items.find(
        (candidate) => candidate.id === item.id,
      );
    await grantToRoles(author, ["commerce.supply_cost.save"]);
    const termsBefore = (await priced())?.costTerms ?? null;
    journey.cost = {
      inventoryItemId: item.id,
      expectedEntryRevision: termsBefore?.entryRevision ?? null,
      currency: "JPY",
      packQuantity: 1,
      packUnit: firstInput.quantity.unit,
      packPriceMinor: 4_200,
      supplierId: null,
      bulkTier: null,
      notes: null,
    };
    await ask(
      author,
      paths.chat,
      marked,
      fixture.route.model,
      "LATERCOST now.",
      "LATERCOST_first",
    );
    await expect
      .poll(() => journey.outputs.LATERCOST?.length ?? 0, { timeout: 60_000 })
      .toBe(1);
    await finished(author, marked);
    expect(lastOutput("LATERCOST")).toContain("operation_staged");
    expect(lastOutput("LATERCOST")).toContain(
      "the person who asked must allow it",
    );
    expect((await priced())?.costTerms ?? null).toEqual(termsBefore);
    const costSaved = await allowWaitingOperation(fixture, author, marked);
    expect(costSaved.status, JSON.stringify(costSaved.body)).toBe(200);
    expect((await priced())?.costTerms).toMatchObject({
      packPriceMinor: 4_200,
      entryRevision: (termsBefore?.entryRevision ?? 0) + 1,
    });
    expect(journey.outputs.LATERCOST).toHaveLength(1);
    expect(await waitingOperations(fixture, author)).toEqual([]);

    for (const outputs of Object.values(journey.outputs))
      for (const text of outputs) expect(text).not.toContain("access controls");

    await writeArtifact("operations/suppliers.json", {
      status: "passed",
      supplierCard: evidence.supplierCard,
      activity: evidence.supplierActivity,
      purchasingOffRefusal: lastOutput("NOPURCHASING"),
      duplicateSupplierRefusal: lastOutput("SUPPLIERAGAIN"),
      tNumberRefusal: lastOutput("BADTNUMBER"),
    });
    task.meta.chatAgentRecipesSuppliers = {
      ...evidence,
      recipe: {
        id: source.recipeId,
        revisionBefore: source.revision,
        revisionAfter: edited?.revision,
      },
      staleRefusal: stale,
      wrongUnitRefusal: wrongUnit.body,
      duplicateSupplierRefusal: lastOutput("SUPPLIERAGAIN"),
      purchasingOffRefusal: lastOutput("NOPURCHASING"),
      tNumberRefusal: lastOutput("BADTNUMBER"),
      modelRequests: journey.modelRequests,
    };
  },
);

async function personPosts(
  fixture: MemoryFixture,
  path: string,
  body: unknown,
  status = 200,
): Promise<unknown> {
  const headers = commerceHeaders(fixture.author.session);
  headers.set("idempotency-key", crypto.randomUUID());
  const response = await exports.default.fetch(
    `https://localhost${fixture.paths.organisation}/${path}`,
    { method: "POST", headers, body: JSON.stringify(body) },
  );
  expect(response.status, await response.clone().text()).toBe(status);
  return response.json();
}

function tNumberOf(
  entry: Awaited<ReturnType<typeof directoryEntry>>,
): string | null {
  const value = entry.attributeValues.find(
    (attribute) => attribute.attributeId === "invoice_registration_number",
  )?.value;
  return value?.kind === "short_text" ? String(value.value) : null;
}

async function directoryEntry(entryId: string) {
  const plane = new CommerceEntityPlaneClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const read = await plane.readListEntry(
    parseListEntryReadRequest({
      merchantId: MERCHANT_ID,
      listId: "supplier_directory",
      entryId,
    }),
  );
  if (!read.ok || read.value.kind === "missing")
    throw new Error(`No entry ${entryId}`);
  return read.value.entry;
}

async function directoryHas(entryId: string): Promise<boolean> {
  try {
    await directoryEntry(entryId);
    return true;
  } catch {
    return false;
  }
}

async function chatThrough(
  fixture: MemoryFixture,
  word: string,
  options: Readonly<{ action?: string }>,
): Promise<Readonly<{ action: unknown; chat: ConversationId }>> {
  const person = fixture.author;
  const conversationId = await startChat(fixture, fixture.author, word);
  const pause = await pausedRequest(person, fixture.paths.chat, conversationId);
  if (options.action !== undefined)
    expect(pause.permission).toMatchObject({ action: options.action });
  const allowed = await allowAsPortal(
    person.organisationId,
    person.session,
    pause.id,
  );
  expect(allowed.status, await allowed.clone().text()).toBe(200);
  const resumed = await resumeChat(
    person,
    fixture.paths.chat,
    conversationId,
    pause.id,
  );
  expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
  await finished(person, conversationId);
  return { action: pause.permission.action, chat: conversationId };
}

async function replyToModel(
  journey: Journey,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  journey.modelRequests += 1;
  const id = `recipes_${String(journey.modelRequests)}`;
  const reply = (text: string): Response =>
    openRouterText(JSON.stringify({ kind: "reply", text }), id);
  const called = lastCalledTool(body);
  const all = scripts(journey);
  const word = messageWord(body, ["GETREADY", ...Object.keys(all)]);
  if (word === "GETREADY")
    return called === null
      ? openRouterToolCall(
          "request_permission",
          {
            capabilityIds: ["commerce.entity_plane.context"],
            entityTypeReads: [],
          },
          `call_${id}`,
        )
      : reply("Ready.");
  const script = all[word];
  if (script === undefined) throw new Error(`No script for ${word}`);
  const callTool = async (): Promise<Response> => {
    if (script.outsideText === true) await journey.readOutsideText();
    return openRouterToolCall(script.tool, script.args(), `call_${id}`);
  };
  if (called === null)
    return offeredToolNames(body).includes(script.tool)
      ? callTool()
      : openRouterToolCall(
          "tool_search",
          { query: script.tool, limit: 1 },
          `call_${id}`,
        );
  const output = requireLastToolOutput(body);
  switch (called) {
    case "tool_search":
      if (offeredToolNames(body).includes(script.tool)) return callTool();
      if (script.ask === undefined)
        throw new Error(`${word} found no ${script.tool}: ${output}`);
      return openRouterToolCall(
        "request_permission",
        { capabilityIds: script.ask.capabilityIds, entityTypeReads: [] },
        `call_${id}`,
      );
    case "request_permission":
      expect(output).toContain("Allow prompt");
      return reply("I asked for permission.");
    case script.tool: {
      if (output.includes("Allow prompt")) {
        expect(output).not.toContain("access controls");
        return reply("I asked for permission.");
      }
      journey.outputs[word] = [...(journey.outputs[word] ?? []), output];
      return reply(`Finished ${word}.`);
    }
    default:
      throw new Error(`Unexpected tool ${called} for ${word}`);
  }
}
