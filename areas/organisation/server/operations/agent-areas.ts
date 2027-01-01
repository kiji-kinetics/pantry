import type {
  AgentOperationsSnapshot,
  AgentResponsibilityScope,
} from "@kiji-kinetics/agent/data/agent-operations";
import { responsibilityScopeCommerce } from "@kiji-kinetics/agent/data/agent-operations/scope-commerce";
import {
  defineOperation,
  refused,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, RECORD_ID } from "@kiji-kinetics/operations/read";
import { assertNever, sameJson } from "@kiji-kinetics/std";
import { Type } from "typebox";
import {
  agentChange,
  AGENT_STEP,
  AREA_NAME,
  findArea,
  isRefused,
  LABELS,
  named,
  sameName,
  typedText,
  type AgentPlan,
} from "./agent-change";

type AreaMade = Readonly<{ areaId: string; changed: boolean }>;

export const agentAreaCreate = defineOperation({
  ...AGENT_STEP,
  id: "agent_area.create",
  title: { en: "Add an area of work", ja: "エリアを追加" },
  description:
    "Add an area of work for the agents of the shop, such as Purchasing or Shop floor. Give its name and its purpose. An agent works in an area, and the area says which records it looks after. agents_read lists the areas.",
  words: {
    en: "new area, department for agents, new team for the agents, operational area",
    ja: "エリアを作る、新しい担当エリア、エージェントの部門、業務エリア",
  },
  input: Type.Object(
    {
      name: typedText(2, 120),
      purpose: typedText(2, 2_000),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { areaId: RECORD_ID, changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  subject: (_input, outcome) => ({
    type: "agent_area",
    id: outcome?.areaId ?? null,
  }),
  level: 3,
  repeat: "key",
  undo: { kind: "final" },
  next: "No agent works in the area yet. agent_start puts an agent to work there, and agent_area_scope_add says which records the area looks after.",
  say: {
    en: ({ changed }) =>
      changed ? "The area is ready." : "The shop has this area already.",
    ja: ({ changed }) =>
      changed ? "エリアを追加しました。" : "このエリアはすでにあります。",
  },
  ...agentChange(
    (
      { areas },
      input: Readonly<{ name: string; purpose: string }>,
    ): AgentPlan<AreaMade> => {
      const name = input.name.trim();
      const purpose = input.purpose.trim();
      const facts = [named(LABELS.name, name), named(LABELS.purpose, purpose)];
      const same = areas.find((area) => sameName(area.name, name));
      if (same !== undefined)
        return same.lifecycle === "active" && same.purpose === purpose
          ? {
              kind: "unchanged",
              facts,
              outcome: { areaId: same.areaId, changed: false },
            }
          : refused("name_taken");
      return {
        kind: "change",
        command: { kind: "create_area", name, purpose },
        facts,
        outcome: ({ recordId }) => ({ areaId: recordId, changed: true }),
      };
    },
  ),
});

const RECORDS = oneOf(["record_type", "own_record_type", "list", "saved_view"]);

const RECORD_WORDS = {
  record_type: { en: "Records of one type", ja: "1種類の記録" },
  own_record_type: {
    en: "Records of one type of the shop",
    ja: "店舗が定義した1種類の記録",
  },
  list: { en: "The records of one list", ja: "1つのリストの記録" },
  saved_view: {
    en: "The records of one saved view",
    ja: "1つの保存済みビューの記録",
  },
} as const satisfies Readonly<Record<string, Words>>;

type ScopeInput = Readonly<{
  area: string;
  records: keyof typeof RECORD_WORDS;
  recordsId: string;
  viewVersion?: number;
}>;

type ScopeMade = Readonly<{
  scopeId: string;
  areaId: string;
  changed: boolean;
}>;

const SCOPE_LABELS = {
  records: { en: "Records", ja: "対象の記録" },
  recordsId: { en: "Type, list or view", ja: "種類、リスト、ビュー" },
} as const satisfies Readonly<Record<string, Words>>;

function scopeOf({
  records,
  recordsId,
  viewVersion,
}: ScopeInput): AgentResponsibilityScope | null {
  switch (records) {
    case "record_type":
    case "own_record_type":
      return {
        kind: "entity_type",
        entityTypeId: {
          origin: records === "record_type" ? "system" : "custom",
          typeId: recordsId,
        },
      };
    case "list":
      return { kind: "commerce_list", listId: recordsId };
    case "saved_view": {
      const query = responsibilityScopeCommerce.use().parseSelectorQuery({
        kind: "saved_commerce_view",
        viewId: recordsId,
        pagination: { limit: 50, cursor: null },
      });
      return query === null || viewVersion === undefined
        ? null
        : {
            kind: "saved_selector",
            selector: { selectorId: recordsId, revision: viewVersion, query },
          };
    }
    default:
      return assertNever(records);
  }
}

function publishedScope(
  { responsibilityScopes }: AgentOperationsSnapshot,
  areaId: string,
  scope: AgentResponsibilityScope,
) {
  return responsibilityScopes.find(
    (one) =>
      one.areaId === areaId &&
      one.lifecycle === "published" &&
      sameJson(one.scope, scope),
  );
}

export const agentAreaScopeAdd = defineOperation({
  ...AGENT_STEP,
  id: "agent_area.scope_add",
  title: { en: "Publish a responsibility scope", ja: "担当範囲を公開" },
  description:
    "Say which records an area of work looks after. records is record_type for a type that every shop has (recordsId is product, order, inventory_item, fulfillment, shipment or stock_policy), own_record_type for a type that the shop made, list for a list, and saved_view for a saved view with its viewVersion. An agent of the area starts on a schedule or an event only when the area has records.",
  words: {
    en: "what the area looks after, responsibility of the agents, scope of the area, which records the agent watches",
    ja: "エリアの担当範囲、エージェントの担当、見守る記録、対象を決める",
  },
  input: Type.Object(
    {
      area: AREA_NAME,
      records: RECORDS,
      recordsId: RECORD_ID,
      viewVersion: Type.Optional(Type.Integer({ minimum: 1 })),
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { scopeId: RECORD_ID, areaId: RECORD_ID, changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  subject: (_input, outcome) => ({
    type: "agent_area",
    id: outcome?.areaId ?? null,
  }),
  level: 3,
  repeat: "key",
  undo: { kind: "final" },
  say: {
    en: ({ changed }) =>
      changed
        ? "The area looks after these records now."
        : "The area looks after these records already.",
    ja: ({ changed }) =>
      changed
        ? "担当範囲を公開しました。"
        : "この担当範囲はすでに公開されています。",
  },
  ...agentChange((shop, input: ScopeInput): AgentPlan<ScopeMade> => {
    const area = findArea(shop, input.area);
    if (isRefused(area)) return area;
    const scope = scopeOf(input);
    if (scope === null) return refused("value_not_valid");
    const { areaId, name } = area.row;
    const facts = [
      named(LABELS.area, name),
      {
        label: SCOPE_LABELS.records,
        before: null,
        after: RECORD_WORDS[input.records],
      },
      { label: SCOPE_LABELS.recordsId, before: null, after: input.recordsId },
    ];
    const same = publishedScope(shop, areaId, scope);
    return same === undefined
      ? {
          kind: "change",
          command: { kind: "publish_responsibility_scope", areaId, scope },
          facts,
          outcome: ({ recordId }) => ({
            scopeId: recordId,
            areaId,
            changed: true,
          }),
        }
      : {
          kind: "unchanged",
          facts,
          outcome: { scopeId: same.scopeId, areaId, changed: false },
        };
  }),
});
