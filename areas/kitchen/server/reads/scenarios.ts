import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

import {
  listCustomerScenarioRevisions,
  listCustomerScenarios,
  projectCustomerScenarioToCosts,
  readCustomerScenario,
} from "../scenarios/customer-scenarios";

const SCENARIOS = 40;
/** Each version is a read of its stored document. */
const VERSIONS = 12;
const STAFF = 24;
const PRODUCTS = 32;
const EQUIPMENT = 40;

const SCENARIO_ID = Type.String({
  pattern: "^[a-z0-9][a-z0-9-]{0,127}$",
  description: "The scenarioId of kitchen_scenarios_read.",
});
const DEMAND = oneOf([
  "manual",
  "historical_day",
  "weekday_curve",
  "production_plan",
]);
/** Money in the minor unit of the currency. */
const MINOR = Type.Integer();

/** The scenarios that people saved in the simulator of the kitchen. */
export const kitchenScenariosRead = defineRead({
  id: "kitchen_scenarios.read",
  title: { en: "Saved simulations", ja: "保存したシミュレーション" },
  description:
    "Read the list of scenarios that people saved in the simulator of the kitchen, the newest first. A scenario is a trial plan of a shift: a floor, staff, products and orders. It is not the plan of the real shop. demand says where its orders come from. For one scenario with its versions, call kitchen_scenario_read; for its costs, call kitchen_scenario_costs_read.",
  words: {
    en: "saved scenarios, simulations of the kitchen, trial shift, what-if plans, simulator list, which scenarios did we save, test plan of the bakery",
    ja: "保存したシナリオ、厨房のシミュレーション、シミュレーターの一覧、試しのシフト、もしもの計画、どのシナリオがありますか",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "kitchen_scenarios", id: null }),
  view: Type.Object(
    boundedList(
      "scenarios",
      Type.Object({
        scenarioId: RECORD_ID,
        title: writtenText("member", 160),
        layoutId: RECORD_ID,
        demand: DEMAND,
        version: Type.Integer(),
        savedAt: ISO_TIME,
      }),
      SCENARIOS,
    ),
  ),
  run: async ({ scope }: ReadContext<Env>) => {
    const scenarios = await listCustomerScenarios(
      scope.database,
      scope.organisationId,
      null,
      SCENARIOS + 1,
    );
    return {
      kind: "found",
      view: {
        scenarios: scenarios.map((scenario) => ({
          scenarioId: scenario.scenarioId,
          title: scenario.title,
          layoutId: scenario.layoutId,
          demand: scenario.demandKind,
          version: scenario.currentRevision,
          savedAt: isoTime(scenario.appliedAt),
        })),
        more: scenarios.length > SCENARIOS,
      },
    };
  },
});

/** One saved scenario and its versions. */
export const kitchenScenarioRead = defineRead({
  id: "kitchen_scenario.read",
  title: { en: "One saved simulation", ja: "シミュレーションの内容" },
  description:
    "Read one saved scenario of the kitchen simulator: its staff with their hours, its products with the number of batches, steps and minutes, and its versions, the newest first. minutes is the longest chain of steps of one batch. Give the scenarioId of kitchen_scenarios_read. It does not give the single steps of a product, and it does not run the simulation. For the floor, call kitchen_floor_layout_read with the layoutId.",
  words: {
    en: "what is in the scenario, staff in the simulation, products and batches in the scenario, older versions, history of the scenario, what changed between versions, who works in the trial shift, how many bakers are in the simulation, batches in the scenario",
    ja: "シナリオの内容、シミュレーションの人数、シナリオの商品と回数、前のバージョン、シナリオの履歴、何が変わりましたか、試しのシフトの担当、シミュレーションのスタッフは何人、焼く回数",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { scenarioId: SCENARIO_ID },
    { additionalProperties: false },
  ),
  subject: ({ scenarioId }) => ({ type: "kitchen_scenario", id: scenarioId }),
  view: Type.Object({
    scenarioId: RECORD_ID,
    title: writtenText("member", 160),
    note: writtenText("member", 1000),
    layoutId: RECORD_ID,
    demand: DEMAND,
    version: Type.Integer(),
    /** Minutes after midnight in the shop. */
    startMinute: Type.Integer(),
    lengthMinutes: Type.Integer(),
    staff: Type.Object(
      boundedList(
        "items",
        Type.Object({
          name: writtenText("member", 120),
          startMinute: Type.Integer(),
          endMinute: Type.Integer(),
        }),
        STAFF,
      ),
    ),
    products: Type.Object(
      boundedList(
        "items",
        Type.Object({
          name: writtenText("member", 160),
          batches: Type.Integer(),
          piecesPerBatch: Type.Integer(),
          steps: Type.Integer(),
          minutes: Type.Integer(),
        }),
        PRODUCTS,
      ),
    ),
    versions: Type.Object(
      boundedList(
        "items",
        Type.Object({
          version: Type.Integer(),
          savedAt: ISO_TIME,
          title: writtenText("member", 160),
          layoutId: RECORD_ID,
          demand: DEMAND,
          staff: Type.Integer(),
          products: Type.Integer(),
          steps: Type.Integer(),
        }),
        VERSIONS,
      ),
    ),
  }),
  run: async ({ env, scope }: ReadContext<Env>, { scenarioId }) => {
    const { database, organisationId } = scope;
    const [stored, history] = await Promise.all([
      readCustomerScenario(env, database, organisationId, scenarioId),
      listCustomerScenarioRevisions(
        env,
        database,
        organisationId,
        scenarioId,
        VERSIONS + 1,
      ),
    ]);
    if (stored === null || history === null) return { kind: "missing" };
    const { summary, document } = stored;
    const newest = history.revisions.find(
      ({ digest }) => digest === summary.currentDigest,
    );
    return {
      kind: "found",
      view: {
        scenarioId,
        title: summary.title,
        note: document.note,
        layoutId: summary.layoutId,
        demand: summary.demandKind,
        version: summary.currentRevision,
        startMinute: document.shiftStartMinute,
        lengthMinutes: Math.round(document.shiftHorizonSeconds / 60),
        staff: {
          items: document.staff.map(
            ({ label, shiftStartMinute, shiftEndMinute }) => ({
              name: label,
              startMinute: shiftStartMinute,
              endMinute: shiftEndMinute,
            }),
          ),
          more: false,
        },
        products: {
          items: document.workflows.map((workflow) => ({
            name: workflow.productName,
            batches: document.demand.arrivals
              .filter(({ workflowId }) => workflowId === workflow.workflowId)
              .reduce((sum, { batches }) => sum + batches, 0),
            piecesPerBatch: workflow.batchYieldPieces,
            steps: workflow.steps.length,
            minutes:
              newest?.workflows.find(
                ({ workflowId }) => workflowId === workflow.workflowId,
              )?.criticalPathMinutes ?? 0,
          })),
          more: false,
        },
        versions: {
          items: history.revisions.map((revision) => ({
            version: revision.revision,
            savedAt: isoTime(revision.appliedAt),
            title: revision.title,
            layoutId: revision.layoutId,
            demand: revision.demandKind,
            staff: revision.staffCount,
            products: revision.workflowCount,
            steps: revision.totalStepCount,
          })),
          more: history.revisions.length > VERSIONS,
        },
      },
    };
  },
});

/** What one scenario would cost, from a run of the simulator. */
export const kitchenScenarioCostsRead = defineRead({
  id: "kitchen_scenario_costs.read",
  title: { en: "Costs of a simulation", ja: "シミュレーションの費用" },
  description:
    "Read what one saved scenario would cost in one shift: staff time, energy, waste and lost sales, in total, by product and by machine. The read runs the simulator, and it saves nothing. All figures are estimates, not the books. Amounts are in the minor unit of currency: yen has none, so 350 is ¥350. prices shop means the prices of the shop; none means that the shop has no prices yet, so the read used default prices. Give the scenarioId of kitchen_scenarios_read. For the real costs of the products, call costs_read.",
  words: {
    en: "what would the scenario cost, cost of the trial shift, simulated labour cost, electricity of the simulation, estimated waste, lost sales in the scenario, is the plan worth it, how much do we throw away in the scenario, power of the ovens in the simulation",
    ja: "シナリオの費用はいくらですか、試しのシフトのコスト、シミュレーションの人件費、電気代の見積もり、廃棄の見込み、売り逃しの見込み、シナリオの廃棄、電気をいちばん使う機械",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    { scenarioId: SCENARIO_ID },
    { additionalProperties: false },
  ),
  subject: ({ scenarioId }) => ({
    type: "kitchen_scenario_costs",
    id: scenarioId,
  }),
  view: Type.Object({
    scenarioId: RECORD_ID,
    title: writtenText("member", 160),
    currency: Type.String({ pattern: "^[A-Z]{3}$" }),
    prices: oneOf(["shop", "none"]),
    totalMinor: MINOR,
    staff: Type.Object({
      handsOnMinutes: Type.Number(),
      busyPercent: Type.Number(),
      costMinor: MINOR,
      extraShift: Type.Boolean(),
      extraShiftMinor: MINOR,
    }),
    energy: Type.Object({ kwh: Type.Number(), costMinor: MINOR }),
    waste: Type.Object({ pieces: Type.Number(), costMinor: MINOR }),
    lostSales: Type.Object({ pieces: Type.Number(), marginMinor: MINOR }),
    products: Type.Object(
      boundedList(
        "items",
        Type.Object({
          name: writtenText("member", 160),
          pieces: Type.Number(),
          handsOnMinutes: Type.Number(),
          staffMinor: MINOR,
          energyMinor: MINOR,
          wastePieces: Type.Number(),
          wasteMinor: MINOR,
          lostPieces: Type.Number(),
          lostMinor: MINOR,
        }),
        PRODUCTS,
      ),
    ),
    equipment: Type.Object(
      boundedList(
        "items",
        Type.Object({
          name: writtenText("member", 160),
          activeMinutes: Type.Number(),
          kwh: Type.Number(),
          costMinor: MINOR,
        }),
        EQUIPMENT,
      ),
    ),
  }),
  run: async ({ env, scope, member, now }: ReadContext<Env>, input) => {
    const projected = await projectCustomerScenarioToCosts({
      env,
      scope,
      actor: member.userId,
      scenarioId: input.scenarioId,
      now,
    });
    if (!projected.ok)
      return projected.error.code === "customer_scenario_not_found"
        ? { kind: "missing" }
        : { kind: "invalid", detail: projected.error.message };
    const { projection, prices } = projected.value;
    if (prices === "unavailable") return { kind: "unavailable" };
    return {
      kind: "found",
      view: {
        scenarioId: projection.scenarioId,
        title: projection.scenarioTitle,
        currency: projection.currency,
        prices,
        totalMinor: projection.totalSimulatedImpactMinor,
        staff: {
          handsOnMinutes: projection.totalHandsOnStaffMinutes,
          busyPercent: projection.workerUtilizationPct,
          costMinor: projection.totalLaborCostMinor,
          extraShift: projection.extraShiftTriggered,
          extraShiftMinor: projection.extraShiftCostMinor,
        },
        energy: {
          kwh: projection.totalEnergyKwh,
          costMinor: projection.totalEnergyCostMinor,
        },
        waste: {
          pieces: projection.totalPredictedWastePieces,
          costMinor: projection.totalPredictedWasteCostMinor,
        },
        lostSales: {
          pieces: projection.totalStockoutPieces,
          marginMinor: projection.totalStockoutLostMarginMinor,
        },
        products: {
          items: projection.skuProjections.map((product) => ({
            name: product.productName,
            pieces: product.producedPieces,
            handsOnMinutes: product.handsOnStaffMinutes,
            staffMinor: product.laborCostMinor,
            energyMinor: product.allocatedEnergyCostMinor,
            wastePieces: product.predictedWastePieces,
            wasteMinor: product.predictedWasteCostMinor,
            lostPieces: product.stockoutPieces,
            lostMinor: product.stockoutLostMarginMinor,
          })),
          more: false,
        },
        equipment: {
          items: projection.equipmentEnergy.map((machine) => ({
            name: machine.label,
            activeMinutes: machine.activeMinutes,
            kwh: machine.energyKwh,
            costMinor: machine.energyCostMinor,
          })),
          more: false,
        },
      },
    };
  },
});
