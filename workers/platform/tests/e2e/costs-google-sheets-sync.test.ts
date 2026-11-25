// Two-way Google Sheets sync on Kitchen Costs & margins:
// creates a live 6-tab formula spreadsheet using the Organisation's Google
// Drive OAuth connection, pulls edited Sheet cells into the shared Yjs draft,
// and auto-pushes updated formulas back to Google Sheets on Save changes.
import { env, exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import {
  COSTS_GOOGLE_SHEET_TABS,
  parseCostsOverview,
  parseCostsSheetWriteResult,
} from "@purin-labs/kitchen-control-api";
import {
  parseVaultHandle,
  storeVaultSecret,
} from "@purin-labs/authority/credential-vault/index";
import { createActiveConnectedIntegration } from "@purin-labs/connections/data/integration-account";
import {
  CommerceEntityPlaneClient,
  configurePatisserieMenu,
} from "@purin-labs/commerce-client";
import { parseUserId } from "@purin-labs/control-api/ids";
import { isRecord } from "@purin-labs/std";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { publishCafeMenu } from "./cafe-order-support";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { network } from "./network";
import { providerClient } from "./pi-sdk-effect-support";

const MERCHANT_ID = "merchant_costs_google_sheets";
const SPREADSHEET_ID = "1testPantrySheetsSyncModel1234567890";
const SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit`;

const SHEET_IDS: Readonly<Record<string, number>> = {
  Assumptions: 0,
  Menu: 101,
  Weekly: 102,
  Supplies: 103,
  BOM: 104,
  Forecast_12w: 105,
};

function makeSheetMeta(title = "Purin Pantry — Financial Projections") {
  return {
    spreadsheetId: SPREADSHEET_ID,
    spreadsheetUrl: SPREADSHEET_URL,
    properties: { title },
    sheets: COSTS_GOOGLE_SHEET_TABS.map((tab) => ({
      properties: { sheetId: SHEET_IDS[tab] ?? 0, title: tab },
    })),
  };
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
  "creates a 6-tab formula Google Sheet, pulls edits into draft, and auto-pushes on Save changes",
  { timeout: 45_000 },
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
      displayName: "bakery@purin.io",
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
            emailAddress: "bakery@purin.io",
            displayName: "Bakery Owner",
          },
        }),
      ),
      http.post("https://sheets.googleapis.com/v4/spreadsheets", async ({ request }) => {
        createCalls += 1;
        const body = (await request.json()) as { properties?: { title?: string } };
        return HttpResponse.json(makeSheetMeta(body.properties?.title));
      }),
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
          return HttpResponse.json({ totalUpdatedSheets: 6 });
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

    // 1. Create a live 6-tab Google Sheet from Pantry
    const createRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "google_sheets_create",
    });
    expect(createRes.status, await createRes.clone().text()).toBe(200);
    const createdBody = (await createRes.json()) as {
      ok: boolean;
      link: { spreadsheetId: string; autoPushOnSave: boolean };
      counts: { products: number; supplies: number; bomLines: number };
    };
    expect(createdBody.ok).toBe(true);
    expect(createdBody.link.spreadsheetId).toBe(SPREADSHEET_ID);
    expect(createdBody.link.autoPushOnSave).toBe(true);
    expect(createdBody.counts.products).toBe(36);
    expect(createdBody.counts.supplies).toBe(34);
    expect(createdBody.counts.bomLines).toBeGreaterThan(100);
    expect(createCalls).toBe(1);
    expect(writeCalls).toBe(1);
    expect(formatCalls).toBe(1);
    expect(Object.keys(writtenTabs).sort()).toEqual(
      [...COSTS_GOOGLE_SHEET_TABS].sort(),
    );

    // Verify GET /commerce/costs surfaces connected & linked status
    const linkedOverviewRes = await fetchCosts(fixture.author, orgPath, "GET");
    const linkedOverview = parseCostsOverview(await linkedOverviewRes.json());
    expect(linkedOverview.googleSheet).toMatchObject({
      driveConnected: true,
      driveAccountEmail: "bakery@purin.io",
      link: {
        spreadsheetId: SPREADSHEET_ID,
        autoPushOnSave: true,
        lastSyncError: null,
      },
    });

    // 2. Simulate operator edits in Google Sheets (Daily Labor -> 45000, first product Price +50, Mon units -> 35)
    const assumptionsRows = structuredClone(writtenTabs.Assumptions!);
    assumptionsRows[5]![1] = 45_000; // B6 = Daily Labor
    writtenTabs.Assumptions = assumptionsRows;

    const firstProd = linkedOverview.products[0]!;
    const menuRows = structuredClone(writtenTabs.Menu!);
    menuRows[4]![8] = firstProd.priceMinor + 50; // I5 = Gross Price
    writtenTabs.Menu = menuRows;

    const weeklyRows = structuredClone(writtenTabs.Weekly!);
    weeklyRows[4]![2] = 35; // C5 = Mon units
    writtenTabs.Weekly = weeklyRows;

    // 3. Pull edits from Google Sheet into Pantry's live Yjs draft
    const pullRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "google_sheets_pull",
    });
    expect(pullRes.status, await pullRes.clone().text()).toBe(200);
    const pullBody = (await pullRes.json()) as {
      ok: boolean;
      changedCount: number;
      changes: Array<{ cellKey: string; value: string | null }>;
    };
    expect(pullBody.ok).toBe(true);
    expect(pullBody.changedCount).toBe(3);
    expect(pullBody.changes).toEqual(
      expect.arrayContaining([
        { cellKey: "overhead:dailyLabor", value: "45000" },
        {
          cellKey: `product:${firstProd.productId}:price`,
          value: String(firstProd.priceMinor + 50),
        },
        { cellKey: `product:${firstProd.productId}:day:0`, value: "35" },
      ]),
    );

    // Verify the live Yjs draft snapshot holds all 3 pulled cells
    const draftRes = await exports.default.fetch(
      `https://localhost${orgPath}/commerce/costs/sheet`,
      { headers: commerceHeaders(fixture.author.session) },
    );
    expect(draftRes.status).toBe(200);
    const draftJson = (await draftRes.json()) as {
      ok: boolean;
      value: { cells: Array<{ cellKey: string; value: string }> };
    };
    expect(draftJson.value.cells).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ cellKey: "overhead:dailyLabor", value: "45000" }),
      ]),
    );

    // 4. Commit via Save changes -> verify auto-push pushes updated labor to Google Sheets!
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

    // 5. Disable autoPushOnSave -> subsequent save should NOT push to Google Sheets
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

    // 6. Unlink Sheet -> status returns link: null
    const unlinkRes = await fetchCosts(fixture.author, orgPath, "POST", {
      kind: "google_sheets_settings",
      unlink: true,
    });
    expect(unlinkRes.status).toBe(200);
    const unlinkJson = (await unlinkRes.json()) as unknown;
    expect(isRecord(unlinkJson) && unlinkJson.link === null).toBe(true);
  },
);
