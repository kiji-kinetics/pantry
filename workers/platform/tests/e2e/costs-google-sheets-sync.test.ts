// Two-way Google Sheets sync on Kitchen Costs & margins (KIT-04): a person
// creates a live 7-tab accounting formula Sheet with the Organisation's Google
// Drive connection, pulls edited Sheet cells into the shared draft (forecast
// and bulk-tier cells too, and only valid cell entries), and Save changes
// pushes the saved model back. A viewer is refused. Each step of the Sheet is
// an operation (FND-12): the chat agent pulls and pushes the linked Sheet on
// one card of the owner, and is refused when no Sheet is linked. The fake Google answers only; product code makes
// each outcome.
import { env, exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { SAVED_COSTS } from "@kiji-kinetics/area-kitchen/server/reads/costs-view";
import {
  parseCostsOverview,
  parseCostsSheetWriteResult,
} from "@kiji-kinetics/kitchen-control-api";
import { COSTS_GOOGLE_SHEET_TABS } from "@kiji-kinetics/area-kitchen/server/costs-google-sheets/workbook";
import {
  parseVaultHandle,
  storeVaultSecret,
} from "@kiji-kinetics/authority/credential-vault/index";
import { createActiveConnectedIntegration } from "@kiji-kinetics/connections/data/integration-account";
import {
  CommerceEntityPlaneClient,
  configurePatisserieMenu,
} from "@kiji-kinetics/commerce-client";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import {
  FORECAST_DEMAND_CURVE_CELL_KEY,
  FORECAST_OPENING_CASH_CELL_KEY,
  OVERHEAD_LABOR_CELL_KEY,
  OVERHEAD_RENT_CELL_KEY,
  productDayCellKey,
  productPriceCellKey,
  supplyFieldCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import {
  chatDirect,
  chatThrough,
  lastOutput,
  replyToModel,
  toolValue,
  writeArtifact,
  type Script,
} from "./bake-support";
import { publishCafeMenu } from "./cafe-order-support";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";
import { fetchCosts } from "./costs-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { network } from "./network";
import {
  allowWaitingOperation,
  operate,
  waitingOperations,
} from "./operation-support";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_costs_google_sheets";
const SPREADSHEET_ID = "1testPantrySheetsSyncModel1234567890";
const SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit`;

const SHEET_IDS: Readonly<Record<string, number>> = {
  Income_Statement: 100,
  Assumptions: 0,
  Menu: 101,
  Weekly: 102,
  Supplies: 103,
  BOM: 104,
  Forecast_12w: 105,
};

function makeSheetMeta(title = "Kiji Pantry — Financial Projections") {
  return {
    spreadsheetId: SPREADSHEET_ID,
    spreadsheetUrl: SPREADSHEET_URL,
    properties: { title },
    sheets: COSTS_GOOGLE_SHEET_TABS.map((tab) => ({
      properties: { sheetId: SHEET_IDS[tab] ?? 0, title: tab },
    })),
  };
}

type AgentJourney = {
  readonly outputs: Record<string, string[]>;
  readonly offered: Set<string>;
};

function agentScripts(): Readonly<Record<string, Script>> {
  return {
    READCOSTS: {
      tool: "costs_read",
      args: () => SAVED_COSTS,
      ask: [],
    },
    PULLSHEET: {
      tool: "costs_google_sheet_pull",
      args: () => ({}),
      ask: ["commerce.supply_cost.save"],
    },
    PUSHSHEET: {
      tool: "costs_google_sheet_push",
      args: () => ({}),
      ask: ["commerce.supply_cost.save"],
    },
  };
}

async function readDraftCells(
  person: Member,
  organisationPath: string,
): Promise<Record<string, string>> {
  const response = await exports.default.fetch(
    `https://localhost${organisationPath}/commerce/costs/sheet`,
    { headers: commerceHeaders(person.session) },
  );
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    value: { cells: Array<{ cellKey: string; value: string }> };
  };
  return Object.fromEntries(
    body.value.cells.map((cell) => [cell.cellKey, cell.value]),
  );
}

it(
  "creates a 7-tab accounting Google Sheet, pulls edits into the draft, pushes on Save changes, and lets the agent push and pull",
  { timeout: 300_000 },
  async () => {
    const fixture = await installMemoryFixture();
    const orgPath = `/v1/control/organisations/${encodeURIComponent(fixture.organisationId)}`;
    await connectCommerceFixture(
      fixture.author.organisationId,
      fixture.author.userId,
      MERCHANT_ID,
    );
    const seedNow = new Date();
    const native = providerClient();
    const demo = await native.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: fixture.author.organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: seedNow.toISOString(),
    });
    expect(demo.ok).toBe(true);
    await publishCafeMenu(MERCHANT_ID);
    const entityPlane = new CommerceEntityPlaneClient({
      baseUrl: "http://commerce.test",
      serviceToken: "commerce-e2e-token",
      fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
    });
    await configurePatisserieMenu(native, MERCHANT_ID, seedNow, 14, {
      entityPlane: {
        client: entityPlane,
        organisationId: String(fixture.author.organisationId),
        principalId: fixture.author.userId,
      },
    });

    // Initially Drive is not connected
    const initialRes = await fetchCosts(fixture.author, orgPath, "GET");
    expect(initialRes.status).toBe(200);
    const initialOverview = parseCostsOverview(await initialRes.json());
    expect(initialOverview.googleSheet).toMatchObject({
      driveConnected: false,
      link: null,
    });

    // Connect an active Google Drive account with Vault OAuth tokens
    const scope = await requireOrganisationExecutionScope(
      env,
      fixture.organisationId,
    );
    const userId = parseUserId(fixture.author.userId);
    const handle = parseVaultHandle("vault:gdrive:costs-sheets-e2e");
    if (!userId.ok || !handle.ok) {
      throw new Error("Invalid test identity");
    }
    const now = Date.now();
    Object.defineProperty(env, "GDRIVE_OAUTH_CLIENT_ID", {
      configurable: true,
      value: "test-gdrive-client-id",
    });
    Object.defineProperty(env, "GDRIVE_OAUTH_CLIENT_SECRET", {
      configurable: true,
      value: "test-gdrive-client-secret",
    });
    const storedSecret = await storeVaultSecret({
      db: scope.database,
      keys: env,
      organisationId: fixture.organisationId,
      handle: handle.value,
      secret: {
        kind: "oauth_tokens",
        accessToken: "initial-token",
        refreshToken: "refresh-token-sheets",
        expiry: { kind: "provider_managed" },
      },
      now,
    });
    expect(storedSecret.ok).toBe(true);
    await createActiveConnectedIntegration(scope.database, {
      organisationId: fixture.organisationId,
      provider: "google_drive",
      providerSubjectId: "drive-owner-sheets",
      environment: "development",
      authMode: "shared_pantry_app",
      authority: { kind: "connection_credential", credentialRef: handle.value },
      grantedScopes: ["https://www.googleapis.com/auth/drive.file"],
      createdByUserId: userId.value,
      providerAccountId: "drive-owner-sheets",
      accountKind: "resource",
      displayName: "bakery@kiji.sh",
      capabilities: ["file.read"],
      audiencePolicy: { kind: "operator" },
      retentionPolicy: { kind: "organisation_default" },
      now,
    });

    // Track in-memory Google Sheet state across API v4 calls
    const writtenTabs: Record<string, unknown[][]> = {};
    let createCalls = 0;
    let writeCalls = 0;
    let formatCalls = 0;
    let clearCalls = 0;

    network.use(
      http.post("https://oauth2.googleapis.com/token", () =>
        HttpResponse.json({
          access_token: "fresh-sheets-token",
          expires_in: 3600,
          token_type: "Bearer",
        }),
      ),
      http.get("https://www.googleapis.com/drive/v3/about", () =>
        HttpResponse.json({
          user: {
            permissionId: "drive-owner-sheets",
            emailAddress: "bakery@kiji.sh",
            displayName: "Bakery Owner",
          },
        }),
      ),
      http.post(
        "https://sheets.googleapis.com/v4/spreadsheets",
        async ({ request }) => {
          createCalls += 1;
          const body = (await request.json()) as {
            properties?: { title?: string };
          };
          return HttpResponse.json(makeSheetMeta(body.properties?.title));
        },
      ),
      http.get(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}`,
        () => HttpResponse.json(makeSheetMeta()),
      ),
      http.post(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values\\:batchClear`,
        () => {
          clearCalls += 1;
          return HttpResponse.json({ clearedRanges: [] });
        },
      ),
      http.post(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values\\:batchUpdate`,
        async ({ request }) => {
          writeCalls += 1;
          const body = (await request.json()) as {
            data?: Array<{ range: string; values: unknown[][] }>;
          };
          for (const entry of body.data ?? []) {
            const tab = entry.range.split("!")[0]!;
            writtenTabs[tab] = entry.values;
          }
          return HttpResponse.json({
            totalUpdatedSheets: COSTS_GOOGLE_SHEET_TABS.length,
          });
        },
      ),
      http.post(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}\\:batchUpdate`,
        () => {
          formatCalls += 1;
          return HttpResponse.json({ replies: [] });
        },
      ),
      http.get(
        `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values\\:batchGet`,
        ({ request }) => {
          const url = new URL(request.url);
          const ranges = url.searchParams.getAll("ranges");
          return HttpResponse.json({
            spreadsheetId: SPREADSHEET_ID,
            valueRanges: ranges.map((range) => {
              const tab = range.split("!")[0]!;
              return { range, values: writtenTabs[tab] ?? [] };
            }),
          });
        },
      ),
    );

    // 1. A viewer may not link, push or pull a Sheet: each one is an
    //    operation of an operator (FND-12).
    const shop = { organisationId: fixture.organisationId };
    const NEW_SHEET = {
      spreadsheet: null,
      pushNow: true,
      autoPushOnSave: true,
    };
    for (const [operation, input] of [
      ["costs_google_sheet.link", NEW_SHEET],
      ["costs_google_sheet.push", {}],
      ["costs_google_sheet.pull", {}],
    ] as const) {
      const refused = await operate(shop, fixture.viewer, operation, input);
      expect(refused.status, operation).toBe(404);
    }
    expect(createCalls).toBe(0);
    // With no Sheet, a push and a pull say so, and Google gets no call.
    for (const operation of [
      "costs_google_sheet.push",
      "costs_google_sheet.pull",
    ]) {
      const early = await operate(shop, fixture.author, operation, {});
      expect(early.status, operation).toBe(409);
      expect(early.body).toMatchObject({ error: "google_sheet_not_linked" });
    }
    expect(writeCalls).toBe(0);

    // 2. The owner makes a live 7-tab accounting Google Sheet from Pantry.
    //    The answer names the Sheet by its id, and holds no token and no text.
    const created = await operate(
      shop,
      fixture.author,
      "costs_google_sheet.link",
      NEW_SHEET,
    );
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body).toMatchObject({
      outcome: {
        spreadsheetId: SPREADSHEET_ID,
        changed: true,
        pushed: true,
        autoPushOnSave: true,
      },
    });
    expect(createCalls).toBe(1);
    expect(writeCalls).toBe(1);
    expect(formatCalls).toBe(1);
    expect(Object.keys(writtenTabs).sort()).toEqual(
      [...COSTS_GOOGLE_SHEET_TABS].sort(),
    );
    const incomeLabels = (writtenTabs.Income_Statement ?? []).map((row) =>
      String(row[0] ?? ""),
    );
    expect(incomeLabels).toContain("Net Revenue (Ex-Tax)");
    expect(incomeLabels).toContain("Total Cost of Goods Sold (COGS)");
    expect(incomeLabels).toContain("Gross Profit");
    expect(incomeLabels).toContain("Total Operating Expenses (OpEx)");
    expect(incomeLabels).toContain("Operating Income (EBIT / EBITDA)");
    expect(incomeLabels).toContain("GROSS PROFIT BY CATEGORY (DAILY)");
    expect(incomeLabels).toContain("12-WEEK CASH FLOW SUMMARY BRIDGE");
    // The shop has one Sheet: a second new Sheet is refused, and Google gets
    // no call. The same Sheet again changes nothing.
    const second = await operate(
      shop,
      fixture.author,
      "costs_google_sheet.link",
      NEW_SHEET,
    );
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ error: "google_sheet_linked" });
    const same = await operate(
      shop,
      fixture.author,
      "costs_google_sheet.link",
      {
        spreadsheet: SPREADSHEET_URL,
        pushNow: true,
        autoPushOnSave: true,
      },
    );
    expect(same.body).toMatchObject({
      outcome: { spreadsheetId: SPREADSHEET_ID, changed: false, pushed: false },
    });
    expect(createCalls).toBe(1);
    expect(writeCalls).toBe(1);

    // Verify GET /commerce/costs surfaces connected & linked status
    const linkedOverviewRes = await fetchCosts(fixture.author, orgPath, "GET");
    const linkedOverview = parseCostsOverview(await linkedOverviewRes.json());
    expect(linkedOverview.googleSheet).toMatchObject({
      driveConnected: true,
      driveAccountEmail: "bakery@kiji.sh",
      link: {
        spreadsheetId: SPREADSHEET_ID,
        autoPushOnSave: true,
        lastSyncError: null,
      },
    });

    // 3. People edit the Sheet: daily labor, the first product's price and
    //    Monday units, the opening cash and the demand curve of the forecast,
    //    and the 7-day bulk minimum of the first supply. One row names a
    //    product that Pantry does not have, and the supplier terms cell holds
    //    a value that the draft refuses: the pull skips both.
    const assumptionsRows = structuredClone(writtenTabs.Assumptions!);
    assumptionsRows[5]![1] = 45_000; // B6 = Daily Labor
    assumptionsRows[15]![1] = 7_000_000; // B16 = Opening Bank Cash
    assumptionsRows[16]![1] = "growth_ramp"; // B17 = Demand curve
    assumptionsRows[17]![1] = "net_45"; // B18 = Supplier terms, not valid
    writtenTabs.Assumptions = assumptionsRows;

    const firstProd = linkedOverview.products[0]!;
    const menuRows = structuredClone(writtenTabs.Menu!);
    menuRows[4]![8] = firstProd.priceMinor + 50; // I5 = Gross Price
    menuRows.splice(5, 0, ["product_not_in_pantry", "Unknown"]);
    writtenTabs.Menu = menuRows;

    const weeklyRows = structuredClone(writtenTabs.Weekly!);
    weeklyRows[4]![2] = 35; // C5 = Mon units
    writtenTabs.Weekly = weeklyRows;

    const suppliesRows = structuredClone(writtenTabs.Supplies!);
    const firstSupplyId = String(suppliesRows[4]![0]);
    suppliesRows[4]![10] = 12.5; // K5 = 7-day bulk minimum
    writtenTabs.Supplies = suppliesRows;

    // 4. The owner pulls the edits into the shared draft. The answer has
    //    counts and the id of the change, and no cell.
    const pull = await operate(
      shop,
      fixture.author,
      "costs_google_sheet.pull",
      {},
    );
    expect(pull.status, JSON.stringify(pull.body)).toBe(200);
    const pulledCells = {
      [OVERHEAD_LABOR_CELL_KEY]: "45000",
      [productPriceCellKey(firstProd.productId)]: String(
        firstProd.priceMinor + 50,
      ),
      [productDayCellKey(firstProd.productId, 0)]: "35",
      [FORECAST_OPENING_CASH_CELL_KEY]: "7000000",
      [FORECAST_DEMAND_CURVE_CELL_KEY]: "growth_ramp",
      [supplyFieldCellKey(firstSupplyId, "bulkMin7dQuantity")]: "12.5",
    };
    const pullBody = (
      pull.body as {
        outcome: { edit: string; changedCount: number; skippedCount: number };
      }
    ).outcome;
    expect(pullBody).toMatchObject({
      changed: true,
      changedCount: Object.keys(pulledCells).length,
      skippedCount: 2,
    });
    expect(await readDraftCells(fixture.author, orgPath)).toMatchObject(
      pulledCells,
    );
    // The undo of the draft takes the whole pull back, and a second pull
    // brings the same cells again.
    const undone = await operate(
      shop,
      fixture.author,
      "costs_sheet.edit_undo",
      {
        edit: pullBody.edit,
      },
    );
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect(await readDraftCells(fixture.author, orgPath)).toEqual({});
    const pulledAgain = await operate(
      shop,
      fixture.author,
      "costs_google_sheet.pull",
      {},
    );
    expect(pulledAgain.body).toMatchObject({
      outcome: { changed: true, changedCount: Object.keys(pulledCells).length },
    });
    expect(await readDraftCells(fixture.author, orgPath)).toMatchObject(
      pulledCells,
    );

    // 5. Save changes commits labor and rent, then pushes the saved model.
    const writeCallsBeforeSave = writeCalls;
    const saveRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "save_sheet",
      merchantRevision: linkedOverview.merchantRevision,
      requestedAt: new Date().toISOString(),
      planWrite: {
        expectedPlanRevision: linkedOverview.costPlan.revision,
        dailyLaborMinor: 45_000,
        dailyRentMinor: 20_000,
        products: [],
      },
      priceWrites: [],
      supplyWrites: [],
    });
    expect(saveRes.status, await saveRes.clone().text()).toBe(200);
    const saveParsed = parseCostsSheetWriteResult(await saveRes.json());
    expect(saveParsed.googleSheetPushed).toBe(true);
    expect(writeCalls).toBe(writeCallsBeforeSave + 1);
    expect(clearCalls).toBeGreaterThanOrEqual(1);
    // Confirm the freshly pushed Sheet reflects the saved daily labor (45000) & rent (20000)
    expect(writtenTabs.Assumptions?.[5]?.[1]).toBe(45_000);
    expect(writtenTabs.Assumptions?.[6]?.[1]).toBe(20_000);

    // 6. The chat agent pulls a later edit of the Sheet into the draft. The
    //    owner allows the capability once. The cells go into a draft that
    //    each member reads, and the chat of the owner read the costs before,
    //    so the pull waits on one card. The owner allows it, and the server
    //    makes the pull: nobody asks a second time.
    const journey: AgentJourney = { outputs: {}, offered: new Set() };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        replyToModel.bind(null, journey, agentScripts),
      ),
    );
    // The read needs no prompt: the role of the owner opens the page.
    await chatDirect(fixture, fixture.author, "READCOSTS");
    const agentRows = structuredClone(writtenTabs.Assumptions!);
    agentRows[6]![1] = 21_000; // B7 = Daily Rent
    writtenTabs.Assumptions = agentRows;
    const pullChat = await chatThrough(fixture, fixture.author, "PULLSHEET");
    const agentPull = toolValue(lastOutput(journey, "PULLSHEET"));
    const rentCell = async () =>
      (await readDraftCells(fixture.author, orgPath))[OVERHEAD_RENT_CELL_KEY];
    if (agentPull.kind === "operation_staged") {
      expect(await rentCell()).toBeUndefined();
      const [card, ...others] = await waitingOperations(shop, fixture.author);
      expect(others).toEqual([]);
      expect(card).toMatchObject({ operation: "costs_google_sheet.pull" });
      // The card names the Sheet in a value, and no cell of it.
      expect(JSON.stringify(card?.facts)).not.toContain("21000");
      const allowed = await allowWaitingOperation(
        shop,
        fixture.author,
        pullChat,
      );
      expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    } else {
      expect(agentPull).toMatchObject({
        kind: "operation_done",
        outcome: { changedCount: 1, skippedCount: 0 },
      });
    }
    expect(await rentCell()).toBe("21000");

    // 7. The chat agent pushes the saved model. A push replaces what the
    //    tabs of the Sheet hold, so it waits for the owner on a card.
    const writesBeforeAgentPush = writeCalls;
    const pushChat = await chatDirect(fixture, fixture.author, "PUSHSHEET");
    expect(toolValue(lastOutput(journey, "PUSHSHEET"))).toMatchObject({
      kind: "operation_staged",
    });
    expect(writeCalls).toBe(writesBeforeAgentPush);
    const [pushCard] = await waitingOperations(shop, fixture.author);
    expect(pushCard).toMatchObject({
      operation: "costs_google_sheet.push",
      level: 2,
    });
    const agentPush = await allowWaitingOperation(
      shop,
      fixture.author,
      pushChat,
    );
    expect(agentPush.status, JSON.stringify(agentPush.body)).toBe(200);
    expect(writeCalls).toBe(writesBeforeAgentPush + 1);
    // The push sends the saved model, not the pulled draft cell.
    expect(writtenTabs.Assumptions?.[6]?.[1]).toBe(20_000);

    // 8. With the automatic push off, a later save sends nothing to Google.
    //    The answer has the setting of before, which the undo gives back.
    const toggled = await operate(
      shop,
      fixture.author,
      "costs_google_sheet.auto_push_set",
      { autoPushOnSave: false },
    );
    expect(toggled.body).toMatchObject({
      outcome: { autoPushOnSave: false, before: true },
    });
    const writesAfterDisable = writeCalls;
    const saveRes2 = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "save_sheet",
      merchantRevision: saveParsed.merchantRevision,
      requestedAt: new Date().toISOString(),
      planWrite: {
        expectedPlanRevision: saveParsed.planRevision,
        dailyLaborMinor: 46_000,
        dailyRentMinor: 20_000,
        products: [],
      },
      priceWrites: [],
      supplyWrites: [],
    });
    expect(saveRes2.status, await saveRes2.clone().text()).toBe(200);
    const saveParsed2 = parseCostsSheetWriteResult(await saveRes2.json());
    expect(saveParsed2.googleSheetPushed).toBeUndefined();
    expect(writeCalls).toBe(writesAfterDisable);

    // 9. The owner unlinks the Sheet: the page has no link, and a second
    //    unlink changes nothing.
    const unlinked = await operate(
      shop,
      fixture.author,
      "costs_google_sheet.unlink",
      {},
    );
    expect(unlinked.body).toMatchObject({ outcome: { changed: true } });
    expect(
      parseCostsOverview(
        await (await fetchCosts(fixture.author, orgPath, "GET")).json(),
      ).googleSheet,
    ).toMatchObject({ link: null });
    expect(
      (await operate(shop, fixture.author, "costs_google_sheet.unlink", {}))
        .body,
    ).toMatchObject({ outcome: { changed: false } });

    // 10. With no linked Sheet, the agent's push gets no card: it sends
    //     nothing and says why.
    const writesAfterUnlink = writeCalls;
    await chatDirect(fixture, fixture.author, "PUSHSHEET");
    expect(lastOutput(journey, "PUSHSHEET")).toContain(
      "No Google Sheet is linked",
    );
    expect(await waitingOperations(shop, fixture.author)).toEqual([]);
    expect(writeCalls).toBe(writesAfterUnlink);

    await writeArtifact("plan-86/costs-google-sheets-sync.json", {
      created: created.body,
      personPull: pullBody,
      agentPull,
      agentPush: agentPush.body,
      googleCalls: { createCalls, writeCalls, formatCalls, clearCalls },
    });
  },
);
