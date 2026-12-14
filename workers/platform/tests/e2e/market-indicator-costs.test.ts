// Plan 140 — Japan indicator ingredient price catalogue:
// Authenticated scraper batch ingestion (tax stripping, multi-source median,
// 90-day outlier quarantine, POLICY_KV refresh), operator/viewer role checks,
// unit compatibility enforcement, Costs & margins fallback precedence over
// unpriced items (and automatic yield to saved supplier pack prices), Google
// Sheets "Market est." export, and Sous Chef parity via market_indicators_search
// and costs_read.
import { env, exports } from "cloudflare:workers";
import { http } from "msw";
import { expect, it, type TestContext } from "vitest";
import {
  calculateBakeryCostsAndMargins,
  defaultCostAssumptions,
  parseMarketIndicatorCatalogResponse,
} from "@kiji-kinetics/kitchen-control-api";
import { buildCostsGoogleSheetWorkbook } from "@kiji-kinetics/area-kitchen/server/costs-google-sheets/workbook";
import {
  CommerceStorefrontClient,
  configurePatisserieMenu,
  includeStorefrontTax,
} from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";

import { publishCafeMenu } from "./cafe-order-support";
import {
  lastCalledTool,
  pausedRequest,
  resumeChat,
} from "./chat-permission-support";
import { commerceHeaders, connectCommerceFixture } from "./commerce-support";
import { fetchCosts, readPortalCosts } from "./costs-support";
import { installMemoryFixture } from "./memory-support";
import { network } from "./network";
import { allowAsPortal } from "./permission-request-support";
import { providerClient } from "./pi-sdk-effect-support";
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
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

const MERCHANT_ID = "merchant_market_indicators";
const SCRAPER_TOKEN = "market-scraper-e2e-token-0000000000000";

declare module "vitest" {
  interface TaskMeta {
    marketIndicatorEvidence?: Record<string, unknown>;
  }
}

async function pushScraperBatch(
  body: unknown,
  token?: string,
): Promise<Response> {
  const headers = new Headers({ "content-type": "application/json" });
  if (token !== undefined) {
    headers.set("authorization", `Bearer ${token}`);
  }
  return exports.default.fetch(
    "https://localhost/v1/internal/market-indicators/observations",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
}

it(
  "ingests Japan indicator batches, applies market_indicator fallback in Costs & margins, yields to real pack prices, and exposes Sous Chef tools",
  { timeout: 180_000 },
  async ({ task }: TestContext): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, reviewer, viewer, paths } = fixture;

    await connectCommerceFixture(
      author.organisationId,
      author.userId,
      MERCHANT_ID,
    );

    const now = new Date();
    const native = providerClient();
    const demo = await native.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: author.organisationId,
      merchantId: MERCHANT_ID,
      profile: "cafe_patisserie",
      createdAt: now.toISOString(),
    });
    if (!demo.ok) throw new Error(JSON.stringify(demo.error));
    await publishCafeMenu(MERCHANT_ID);

    const storefront = new CommerceStorefrontClient({
      baseUrl: "http://commerce.test",
      fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
    });

    // Omit entityPlane so supplies start unpriced (realistic onboarding / R&D state).
    const configured = await configurePatisserieMenu(
      native,
      MERCHANT_ID,
      now,
      14,
    );
    expect(configured.items).toBe(24);
    await includeStorefrontTax(native, storefront, MERCHANT_ID, 800);

    // 1. Scraper push auth and validation checks.
    const unauth = await pushScraperBatch({
      batchId: "batch-unauth",
      scrapedAt: now.toISOString(),
      observations: [],
    });
    expect(unauth.status).toBe(401);

    const wrongToken = await pushScraperBatch(
      { batchId: "batch-wrong", scrapedAt: now.toISOString(), observations: [] },
      "wrong-token-000000000000000000000000000",
    );
    expect(wrongToken.status).toBe(401);

    const invalidPayload = await pushScraperBatch(
      { batchId: "batch-empty", scrapedAt: now.toISOString(), observations: [] },
      SCRAPER_TOKEN,
    );
    expect(invalidPayload.status).toBe(422);

    // 2. Push valid multi-source observations (mix of tax-included 8% and tax-excluded).
    // Butter (450g block):
    //   cotta_biz: ¥1,080 tax-included (8%) -> ¥1,000 ex-tax / 0.45kg = ¥2,222/kg
    //   tomiz_biz: ¥2,400 ex-tax / 1kg      -> ¥2,400/kg
    //   mmart:     ¥20,000 ex-tax / 10kg    -> ¥2,000/kg
    // Sorted: [2000, 2222, 2400] -> median 2222, p25 2111, p75 2311.
    const batch1 = await pushScraperBatch(
      {
        batchId: "jp-batch-2026-12-14-a",
        scrapedAt: now.toISOString(),
        observations: [
          {
            indicatorId: "jp.dairy.butter_unsalted_hokkaido",
            sourceKey: "cotta_biz",
            externalSku: "cotta-butter-450",
            packQuantity: 450,
            packUnit: "gram",
            priceJpy: 1_080,
            taxIncluded: true,
            inStock: true,
            observedAt: now.toISOString(),
          },
          {
            indicatorId: "jp.dairy.butter_unsalted_hokkaido",
            sourceKey: "tomiz_biz",
            externalSku: "tomiz-butter-1kg",
            packQuantity: 1,
            packUnit: "kilogram",
            priceJpy: 2_400,
            taxIncluded: false,
            inStock: true,
            observedAt: now.toISOString(),
          },
          {
            indicatorId: "jp.dairy.butter_unsalted_hokkaido",
            sourceKey: "mmart",
            externalSku: "mmart-butter-10kg",
            packQuantity: 10,
            packUnit: "kilogram",
            priceJpy: 20_000,
            taxIncluded: false,
            inStock: true,
            observedAt: now.toISOString(),
          },
          {
            indicatorId: "jp.dairy.whole_milk",
            sourceKey: "mmart",
            externalSku: "mmart-milk-1l",
            packQuantity: 1,
            packUnit: "liter",
            priceJpy: 270,
            taxIncluded: true,
            inStock: true,
            observedAt: now.toISOString(),
          },
        ],
      },
      SCRAPER_TOKEN,
    );
    expect(batch1.status, await batch1.clone().text()).toBe(200);
    const batch1Json = (await batch1.json()) as Record<string, unknown>;
    expect(batch1Json.acceptedCount).toBe(4);
    expect(batch1Json.quarantinedCount).toBe(0);
    expect(batch1Json.rejectedCount).toBe(0);

    // 3. Push a 5x outlier observation -> must be quarantined and must NOT move median.
    const outlierBatch = await pushScraperBatch(
      {
        batchId: "jp-batch-2026-12-14-outlier",
        scrapedAt: now.toISOString(),
        observations: [
          {
            indicatorId: "jp.dairy.butter_unsalted_hokkaido",
            sourceKey: "cotta_biz",
            externalSku: "cotta-butter-bad-scrape",
            packQuantity: 1,
            packUnit: "kilogram",
            priceJpy: 12_000,
            taxIncluded: false,
            inStock: true,
            observedAt: now.toISOString(),
          },
        ],
      },
      SCRAPER_TOKEN,
    );
    expect(outlierBatch.status).toBe(200);
    const outlierJson = (await outlierBatch.json()) as Record<string, unknown>;
    expect(outlierJson.quarantinedCount).toBe(1);
    expect(outlierJson.acceptedCount).toBe(0);

    // 4. Role boundary & filtered catalogue read.
    const viewerList = await exports.default.fetch(
      `https://localhost${paths.organisation}/commerce/costs/market-indicators?q=butter&unit=gram`,
      { method: "GET", headers: commerceHeaders(viewer.session) },
    );
    expect(viewerList.status).toBe(404);

    const operatorList = await exports.default.fetch(
      `https://localhost${paths.organisation}/commerce/costs/market-indicators?q=butter&unit=gram`,
      { method: "GET", headers: commerceHeaders(reviewer.session) },
    );
    expect(operatorList.status, await operatorList.clone().text()).toBe(200);
    const rawCatalog = (await operatorList.json()) as Record<string, unknown>;
    const catalog = parseMarketIndicatorCatalogResponse({
      market: rawCatalog.market,
      currency: rawCatalog.currency,
      items: rawCatalog.items,
    });
    const butterIndicator = catalog.items.find(
      (item) => item.indicatorId === "jp.dairy.butter_unsalted_hokkaido",
    );
    expect(butterIndicator).toBeDefined();
    expect(butterIndicator?.medianJpyPerDisplayUnit).toBe(2_222);
    expect(butterIndicator?.p25JpyPerDisplayUnit).toBe(2_111);
    expect(butterIndicator?.p75JpyPerDisplayUnit).toBe(2_311);
    expect(butterIndicator?.sampleCount).toBe(3);
    expect(butterIndicator?.sourceCount).toBe(3);

    // 5. Inspect Costs overview before linking: pick an unpriced gram supply item (butter).
    const beforeOverview = await readPortalCosts(author, paths.organisation);
    expect(beforeOverview.currency).toBe("JPY");
    const butterSupply = beforeOverview.items.find(
      (item) =>
        item.category === "ingredient" &&
        item.baseUnit === "gram" &&
        item.costTerms === null &&
        /butter|バター/iu.test(item.name),
    );
    expect(butterSupply, "Expected an unpriced butter ingredient").toBeDefined();
    const butterItemId = butterSupply!.id;

    const beforeCalc = calculateBakeryCostsAndMargins({
      overview: beforeOverview,
    });
    const beforeButterUsage = beforeCalc.supplies.find(
      (s) => s.inventoryItemId === butterItemId,
    );
    expect(beforeButterUsage?.costSource).toBe("unpriced");
    expect(beforeCalc.summary.indicatorSupplyCostCount).toBe(0);

    // 6. Unit mismatch and unknown indicator rejections + viewer link refusal.
    const viewerLink = await exports.default.fetch(
      `https://localhost${paths.organisation}/commerce/costs/market-indicators/links/${encodeURIComponent(butterItemId)}`,
      {
        method: "PUT",
        headers: commerceHeaders(viewer.session),
        body: JSON.stringify({
          indicatorId: "jp.dairy.butter_unsalted_hokkaido",
        }),
      },
    );
    expect(viewerLink.status).toBe(404);

    const wrongUnitLink = await exports.default.fetch(
      `https://localhost${paths.organisation}/commerce/costs/market-indicators/links/${encodeURIComponent(butterItemId)}`,
      {
        method: "PUT",
        headers: commerceHeaders(reviewer.session),
        body: JSON.stringify({ indicatorId: "jp.dairy.whole_milk" }),
      },
    );
    expect(wrongUnitLink.status).toBe(422);
    expect(((await wrongUnitLink.json()) as Record<string, unknown>).error).toBe(
      "market_indicator_unit_mismatch",
    );

    const missingIndicatorLink = await exports.default.fetch(
      `https://localhost${paths.organisation}/commerce/costs/market-indicators/links/${encodeURIComponent(butterItemId)}`,
      {
        method: "PUT",
        headers: commerceHeaders(reviewer.session),
        body: JSON.stringify({ indicatorId: "jp.does.not.exist" }),
      },
    );
    expect(missingIndicatorLink.status).toBe(404);

    // 7. Operator links butter to jp.dairy.butter_unsalted_hokkaido (D2: operator+).
    const linkRes = await exports.default.fetch(
      `https://localhost${paths.organisation}/commerce/costs/market-indicators/links/${encodeURIComponent(butterItemId)}`,
      {
        method: "PUT",
        headers: commerceHeaders(reviewer.session),
        body: JSON.stringify({
          indicatorId: "jp.dairy.butter_unsalted_hokkaido",
        }),
      },
    );
    expect(linkRes.status, await linkRes.clone().text()).toBe(200);

    // 8. Re-read Costs & margins overview -> market_indicator fallback active.
    const linkedOverview = await readPortalCosts(author, paths.organisation);
    expect(linkedOverview.marketIndicators?.[butterItemId]?.indicatorId).toBe(
      "jp.dairy.butter_unsalted_hokkaido",
    );

    const linkedCalc = calculateBakeryCostsAndMargins({
      overview: linkedOverview,
    });
    const linkedButterUsage = linkedCalc.supplies.find(
      (s) => s.inventoryItemId === butterItemId,
    );
    expect(linkedButterUsage?.costSource).toBe("market_indicator");
    expect(linkedButterUsage?.effectiveCostPerBaseUnitMinor).toBeCloseTo(
      2.222,
      3,
    );
    expect(linkedCalc.summary.indicatorSupplyCostCount).toBe(1);
    expect(linkedCalc.summary.missingSupplyCostCount).toBe(
      beforeCalc.summary.missingSupplyCostCount - 1,
    );

    // D1 toggle: useMarketIndicators = false reverts butter to unpriced.
    const disabledCalc = calculateBakeryCostsAndMargins({
      overview: linkedOverview,
      assumptions: {
        ...defaultCostAssumptions(linkedOverview),
        useMarketIndicators: false,
      },
    });
    expect(
      disabledCalc.supplies.find((s) => s.inventoryItemId === butterItemId)
        ?.costSource,
    ).toBe("unpriced");
    expect(disabledCalc.summary.indicatorSupplyCostCount).toBe(0);

    // D4 Google Sheets export: editable pack price blank, Status = "Market est.",
    // Effective Rate falls back to indicator rate.
    const workbook = buildCostsGoogleSheetWorkbook({
      overview: linkedOverview,
      title: "JP Market Indicator Test",
    });
    const suppliesTab = workbook.tabs.find((tab) => tab.title === "Supplies");
    expect(suppliesTab).toBeDefined();
    const butterSheetRow = suppliesTab!.rows.find(
      (row) => row[0] === butterItemId,
    );
    expect(butterSheetRow).toBeDefined();
    expect(butterSheetRow![5]).toBe("");
    expect(butterSheetRow![7]).toBe("");
    expect(String(butterSheetRow![15])).toContain("Market est.");
    expect(String(butterSheetRow![16])).toContain("2.222");

    // 9. Sous Chef chat parity: grant read capability, discover via tool_search,
    // call market_indicators_search and costs_read, and verify real outputs.
    const toolOutputs: Record<string, string> = {};
    let modelTurn = 0;
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        async ({ request }) => {
          const payload = (await request.json()) as Record<string, unknown>;
          modelTurn += 1;
          const id = `jp_ind_${modelTurn}`;
          const reply = (text: string): Response =>
            openRouterText(JSON.stringify({ kind: "reply", text }), id);
          const called = lastCalledTool(payload);
          const word = messageWord(payload, [
            "GETREADY",
            "SEARCHJP",
            "READJPCOSTS",
          ]);
          if (word === "GETREADY") {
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
          }
          if (word === "SEARCHJP") {
            if (called === null) {
              return openRouterToolCall(
                "tool_search",
                { query: "market_indicators_search", limit: 1 },
                `call_${id}`,
              );
            }
            if (called === "tool_search") {
              expect(offeredToolNames(payload)).toContain(
                "market_indicators_search",
              );
              return openRouterToolCall(
                "market_indicators_search",
                {
                  query: "butter",
                  category: "dairy_egg",
                  unit: "gram",
                },
                `call_${id}`,
              );
            }
            toolOutputs.SEARCHJP = requireLastToolOutput(payload);
            return reply("Found Japan butter market indicator.");
          }
          if (word === "READJPCOSTS") {
            if (called === null) {
              return openRouterToolCall(
                "tool_search",
                { query: "costs_read", limit: 1 },
                `call_${id}`,
              );
            }
            if (called === "tool_search") {
              expect(offeredToolNames(payload)).toContain("costs_read");
              return openRouterToolCall(
                "costs_read",
                {
                  dailyTargets: null,
                  bakeShelfWastePct: null,
                  prepRejectPct: null,
                  channelFeeBps: null,
                  includedTaxBps: null,
                  applyBulkTiers: null,
                },
                `call_${id}`,
              );
            }
            const output = requireLastToolOutput(payload);
            if (output.includes("Allow prompt")) {
              return reply("I asked for permission.");
            }
            toolOutputs.READJPCOSTS = output;
            return reply("Read costs with Japan market indicator.");
          }
          throw new Error(`Unexpected prompt word: ${word}`);
        },
      ),
    );

    const readyConv = await startChat(fixture, author, "GETREADY");
    const pause = await pausedRequest(author, fixture.paths.chat, readyConv);
    const allowed = await allowAsPortal(
      author.organisationId,
      author.session,
      pause.id,
    );
    expect(allowed.status, await allowed.clone().text()).toBe(200);
    await resumeChat(author, fixture.paths.chat, readyConv, pause.id);
    await finished(author, readyConv);

    const unwrapToolOutput = (raw: string): Record<string, unknown> => {
      const first: unknown = JSON.parse(raw);
      const second: unknown =
        typeof first === "string" ? JSON.parse(first) : first;
      if (isRecord(second) && isRecord(second.code_mode_value)) {
        return second.code_mode_value;
      }
      if (isRecord(second)) return second;
      throw new Error(`Unexpected tool output: ${raw}`);
    };

    await chatDirect(fixture, author, "SEARCHJP");
    expect(toolOutputs.SEARCHJP).toBeDefined();
    const parsedSearch = unwrapToolOutput(toolOutputs.SEARCHJP!);
    const searchItems = Array.isArray(parsedSearch.items)
      ? parsedSearch.items
      : [];
    expect(
      searchItems.some(
        (entry) =>
          isRecord(entry) &&
          entry.indicatorId === "jp.dairy.butter_unsalted_hokkaido" &&
          entry.medianJpyPerDisplayUnit === 2_222,
      ),
    ).toBe(true);

    const costsConv = await startChat(fixture, author, "READJPCOSTS");
    const costsPause = await pausedRequest(
      author,
      fixture.paths.chat,
      costsConv,
    );
    const costsAllowed = await allowAsPortal(
      author.organisationId,
      author.session,
      costsPause.id,
    );
    expect(costsAllowed.status, await costsAllowed.clone().text()).toBe(200);
    await resumeChat(author, fixture.paths.chat, costsConv, costsPause.id);
    await finished(author, costsConv);
    expect(toolOutputs.READJPCOSTS).toBeDefined();
    const parsedCosts = unwrapToolOutput(toolOutputs.READJPCOSTS!);
    const chatSummary = parsedCosts.summary as Record<string, unknown>;
    expect(chatSummary.indicatorSupplyCostCount).toBe(1);
    const chatSupplies = parsedCosts.supplies as Record<string, unknown>[];
    const chatButter = chatSupplies.find((s) => s.id === butterItemId);
    expect(chatButter?.costSource).toBe("market_indicator");

    // 10. Real shop pack price immediately overrides market_indicator while keeping benchmark.
    const saveRealPack = await fetchCosts(author, paths.organisation, "POST", {
      merchantRevision: linkedOverview.merchantRevision,
      requestedAt: now.toISOString(),
      inventoryItemId: butterItemId,
      expectedEntryRevision: null,
      currency: "JPY",
      packQuantity: 1,
      packUnit: "kilogram",
      packPriceMinor: 2_180,
      supplierId: null,
      bulkTier: null,
      notes: "Real supplier quote",
    });
    expect(saveRealPack.status, await saveRealPack.clone().text()).toBe(200);

    const afterRealOverview = await readPortalCosts(author, paths.organisation);
    const afterRealCalc = calculateBakeryCostsAndMargins({
      overview: afterRealOverview,
    });
    const afterRealButter = afterRealCalc.supplies.find(
      (s) => s.inventoryItemId === butterItemId,
    );
    expect(afterRealButter?.costSource).toBe("standing_pack");
    expect(afterRealButter?.effectiveCostPerBaseUnitMinor).toBeCloseTo(2.18, 3);
    expect(afterRealButter?.marketIndicator?.indicatorId).toBe(
      "jp.dairy.butter_unsalted_hokkaido",
    );
    expect(afterRealCalc.summary.indicatorSupplyCostCount).toBe(0);

    // 11. Unlink removes tenant row while leaving Global DB intact.
    const unlinkRes = await exports.default.fetch(
      `https://localhost${paths.organisation}/commerce/costs/market-indicators/links/${encodeURIComponent(butterItemId)}`,
      {
        method: "DELETE",
        headers: commerceHeaders(reviewer.session),
      },
    );
    expect(unlinkRes.status).toBe(200);

    const scope = await requireOrganisationExecutionScope(
      env,
      author.organisationId,
    );
    const remainingLinks = await scope.database
      .prepare(
        "SELECT COUNT(*) AS count FROM bakery_item_market_indicator WHERE organisation_id = ?1",
      )
      .bind(author.organisationId)
      .first<{ count: number }>();
    expect(Number(remainingLinks?.count ?? -1)).toBe(0);

    const globalRow = await env.DB.prepare(
      "SELECT median_jpy_per_display_unit FROM market_indicator_item WHERE indicator_id = ?1",
    )
      .bind("jp.dairy.butter_unsalted_hokkaido")
      .first<{ median_jpy_per_display_unit: number }>();
    expect(Number(globalRow?.median_jpy_per_display_unit)).toBe(2_222);

    task.meta.marketIndicatorEvidence = {
      butterItemId,
      medianJpyPerKg: butterIndicator?.medianJpyPerDisplayUnit,
      p25JpyPerKg: butterIndicator?.p25JpyPerDisplayUnit,
      p75JpyPerKg: butterIndicator?.p75JpyPerDisplayUnit,
      quarantinedOutliers: outlierJson.quarantinedCount,
      indicatorSupplyCostCountBeforeRealPack:
        linkedCalc.summary.indicatorSupplyCostCount,
      costSourceAfterRealPack: afterRealButter?.costSource,
    };
  },
);
