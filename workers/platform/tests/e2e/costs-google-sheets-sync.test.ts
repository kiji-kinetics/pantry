// Two-way Google Sheets sync on Kitchen Costs & margins (KIT-04): a person
// creates a live 7-tab accounting formula Sheet with the Organisation's Google
// Drive connection, pulls edited Sheet cells into the shared draft (forecast
// and bulk-tier cells too, and only valid cell entries), and Save changes
// pushes the saved model back. A viewer is refused. The chat agent pulls and
// pushes the linked Sheet through the person's own approvals, and is refused
// when no Sheet is linked. The fake Google answers only; product code makes
// each outcome.
import { env, exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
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
import { isRecord } from "@kiji-kinetics/std";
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
import { allowHeldStep } from "./chat-journey-support";
import { publishCafeMenu } from "./cafe-order-support";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { network } from "./network";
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

const COSTS_READ_ARGS = {
  dailyTargets: null,
  bakeShelfWastePct: null,
  prepRejectPct: null,
  channelFeeBps: null,
  includedTaxBps: null,
  applyBulkTiers: null,
};
const STOPPED = "Kiji Pantry stopped this step";

type AgentJourney = {
  readonly outputs: Record<string, string[]>;
  readonly offered: Set<string>;
};

function agentScripts(): Readonly<Record<string, Script>> {
  return {
    READCOSTS: {
      tool: "costs_read",
      args: () => COSTS_READ_ARGS,
      ask: ["commerce.entity_plane.context"],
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

async function fetchCosts(
  person: Member,
  organisationPath: string,
  method: "GET" | "POST",
  body?: unknown,
): Promise<Response> {
  const headers = commerceHeaders(person.session);
  if (method === "POST") {
    headers.set("idempotency-key", crypto.randomUUID());
  }
  return exports.default.fetch(
    `https://localhost${organisationPath}/commerce/costs`,
    {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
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

    // 1. A viewer may not create, push or pull a Sheet: the operator route
    //    does not exist for a viewer.
    for (const kind of [
      "google_sheets_create",
      "google_sheets_push",
      "google_sheets_pull",
    ]) {
      const refused = await fetchCosts(fixture.viewer, orgPath, "POST", {
        kind,
      });
      expect(refused.status, kind).toBe(404);
    }
    expect(createCalls).toBe(0);

    // 2. The owner creates a live 7-tab accounting Google Sheet from Pantry.
    const createRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "google_sheets_create",
    });
    expect(createRes.status, await createRes.clone().text()).toBe(200);
    const createdBody = (await createRes.json()) as {
      ok: boolean;
      link: { spreadsheetId: string; autoPushOnSave: boolean };
      counts: {
        products: number;
        categories: number;
        supplies: number;
        bomLines: number;
      };
    };
    expect(createdBody.ok).toBe(true);
    expect(createdBody.link.spreadsheetId).toBe(SPREADSHEET_ID);
    expect(createdBody.link.autoPushOnSave).toBe(true);
    expect(createdBody.counts.products).toBe(36);
    expect(createdBody.counts.categories).toBeGreaterThan(0);
    expect(createdBody.counts.supplies).toBe(34);
    expect(createdBody.counts.bomLines).toBeGreaterThan(100);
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

    // 4. The owner pulls the edits into the shared draft.
    const pullRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "google_sheets_pull",
    });
    expect(pullRes.status, await pullRes.clone().text()).toBe(200);
    const pullBody = (await pullRes.json()) as {
      ok: boolean;
      changedCount: number;
      skippedCount: number;
    };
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
    expect(pullBody).toMatchObject({
      ok: true,
      changedCount: Object.keys(pulledCells).length,
      skippedCount: 2,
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
    //    owner allows the capability once, and the shared draft asks once,
    //    because the request comes from the owner's private chat.
    const journey: AgentJourney = { outputs: {}, offered: new Set() };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        replyToModel.bind(null, journey, agentScripts),
      ),
    );
    // The first read asks for the Commerce context, then for its reads.
    await chatThrough(fixture, fixture.author, "READCOSTS", 2);
    const agentRows = structuredClone(writtenTabs.Assumptions!);
    agentRows[6]![1] = 21_000; // B7 = Daily Rent
    writtenTabs.Assumptions = agentRows;
    await chatThrough(fixture, fixture.author, "PULLSHEET");
    if (!lastOutput(journey, "PULLSHEET").includes(STOPPED)) {
      throw new Error(`Pull did not wait: ${lastOutput(journey, "PULLSHEET")}`);
    }
    expect(
      (await readDraftCells(fixture.author, orgPath))[OVERHEAD_RENT_CELL_KEY],
    ).toBeUndefined();
    await allowHeldStep(fixture);
    await chatDirect(fixture, fixture.author, "PULLSHEET");
    const agentPull = toolValue(lastOutput(journey, "PULLSHEET"));
    expect(agentPull).toMatchObject({ changedCount: 1, skippedCount: 0 });
    expect(
      (await readDraftCells(fixture.author, orgPath))[OVERHEAD_RENT_CELL_KEY],
    ).toBe("21000");

    // 7. The chat agent pushes the saved model, with one receipt.
    const writesBeforeAgentPush = writeCalls;
    await chatDirect(fixture, fixture.author, "PUSHSHEET");
    expect(lastOutput(journey, "PUSHSHEET")).toContain(STOPPED);
    expect(writeCalls).toBe(writesBeforeAgentPush);
    await allowHeldStep(fixture);
    await chatDirect(fixture, fixture.author, "PUSHSHEET");
    const agentPush = toolValue(lastOutput(journey, "PUSHSHEET"));
    expect(JSON.stringify(agentPush)).toContain("receiptId");
    expect(writeCalls).toBe(writesBeforeAgentPush + 1);
    // The push sends the saved model, not the pulled draft cell.
    expect(writtenTabs.Assumptions?.[6]?.[1]).toBe(20_000);
    for (const name of journey.offered) {
      expect(name).not.toMatch(/google_sheet_(link|create|unlink)/u);
    }

    // 8. Disable autoPushOnSave -> subsequent save should NOT push to Google Sheets
    const toggleRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "google_sheets_settings",
      autoPushOnSave: false,
    });
    expect(toggleRes.status).toBe(200);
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

    // 9. Unlink Sheet -> status returns link: null
    const unlinkRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "google_sheets_settings",
      unlink: true,
    });
    expect(unlinkRes.status).toBe(200);
    const unlinkJson = (await unlinkRes.json()) as unknown;
    expect(isRecord(unlinkJson) && unlinkJson.link === null).toBe(true);

    // 10. With no linked Sheet, the agent's push sends nothing and says why.
    const writesAfterUnlink = writeCalls;
    await chatDirect(fixture, fixture.author, "PUSHSHEET");
    await allowHeldStep(fixture);
    await chatDirect(fixture, fixture.author, "PUSHSHEET");
    expect(lastOutput(journey, "PUSHSHEET")).toContain(
      "No Google Sheet is linked",
    );
    expect(writeCalls).toBe(writesAfterUnlink);

    await writeArtifact("plan-86/costs-google-sheets-sync.json", {
      created: createdBody.counts,
      personPull: pullBody,
      agentPull,
      agentPush,
      googleCalls: { createCalls, writeCalls, formatCalls, clearCalls },
    });
  },
);
