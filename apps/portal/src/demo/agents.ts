import {
  EMPTY_AGENT_OPERATIONS_SNAPSHOT,
  type AgentDefinition,
  type AgentOperationsSnapshot,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { MemoryView } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

import { isRead, ok, type DemoArea } from "./answers";
import { DAY, HOUR } from "./clock";
import { demoText } from "./language";
import { ORGANISATION_ID } from "./workspace";

/* The agents, their schedules and what they know, in the demo shop. */

const TEXT = demoText(
  defineMessages({
    en: {
      sousChef: {
        purpose:
          "Watches the counter and the stock, answers order questions, and prepares changes for review.",
        instructions:
          "Watch the counter stock. Propose a bake before a product runs out. Ask the owner before any price change.",
      },
      purchasing: {
        name: "Purchasing agent",
        role: "Purchasing",
        purpose:
          "Reads supplier mail, follows each delivery, and drafts the replies for review.",
        instructions:
          "Match each supplier message to its purchase request. Draft a reply. A person sends it.",
      },
      menus: {
        name: "Menu agent",
        role: "Menus",
        purpose:
          "Keeps the menu boards and the margins in step with the counter, and prepares each change for review.",
        instructions:
          "Keep each board in step with the menu. Propose a price when a margin falls. A person approves it.",
      },
      shop: { name: "Shop", purpose: "Daily service and the counter" },
      purchasingArea: {
        name: "Purchasing",
        purpose: "Suppliers, deliveries and stock",
      },
      opening: {
        title: "Opening checklist",
        body: "Check the counter levels, the open orders and the deliveries of the day. Report what needs a person.",
      },
      schedules: {
        opening: "Check the stock and the open orders before the shop opens.",
        closing:
          "Report the sales of the day, the unsold pieces and what to bake tomorrow.",
        deliveries:
          "Compare the deliveries of today with the purchase requests.",
      },
      cases: {
        butter:
          "Cultured butter is low: compare two suppliers and prepare the order",
        cups: "The cup delivery is one day late: ask the supplier for a new date",
        catering:
          "Catering order for Saturday: confirm the pieces and the pickup time",
        weekend:
          "Prepare the weekend bake plan from the last four weeks of sales",
      },
      memories: {
        butter: "The butter supplier takes orders for the next day until noon.",
        weekend:
          "On a weekend the shop bakes one more tray of houjicha financiers at 13:30.",
        gift: "The owner wants a handwritten card in each gift box.",
        pies: "Pies sell out after 18:00 on rainy days.",
        piesRevised:
          "Pies sell out after 17:00 on rainy days, and after 18:00 on dry days.",
        cream:
          "Hinata Dairy delivers no cream on a Sunday; order the weekend cream by Friday noon.",
        allergen:
          "A customer who asks about nuts gets the allergen card, not an answer from memory.",
      },
    },
    ja: {
      sousChef: {
        purpose:
          "店頭と在庫を見守り、注文についての質問に答え、変更を準備して確認に回します。",
        instructions:
          "店頭在庫を見守ってください。商品が売り切れる前に焼成を提案してください。価格を変える前に、必ずオーナーに確認してください。",
      },
      purchasing: {
        name: "仕入れエージェント",
        role: "仕入れ",
        purpose:
          "仕入れ先のメールを読み、各納品を追い、返信の下書きを作って確認に回します。",
        instructions:
          "仕入れ先の各メッセージを、対応する発注依頼に結び付けてください。返信の下書きを作ってください。送信は担当者が行います。",
      },
      menus: {
        name: "メニューエージェント",
        role: "メニュー",
        purpose:
          "メニューボードと利益率を店頭に合わせ、各変更を準備して確認に回します。",
        instructions:
          "各ボードをメニューに合わせてください。利益率が下がったら価格を提案してください。承認は担当者が行います。",
      },
      shop: { name: "店舗", purpose: "日々の営業と店頭" },
      purchasingArea: { name: "仕入れ", purpose: "仕入れ先、納品、在庫" },
      opening: {
        title: "開店前のチェックリスト",
        body: "店頭在庫、未完了の注文、当日の納品を確認してください。担当者が必要なことを報告してください。",
      },
      schedules: {
        opening: "開店前に、在庫と未完了の注文を確認します。",
        closing: "当日の売上、売れ残り、明日焼く商品を報告します。",
        deliveries: "当日の納品を発注依頼と照らし合わせます。",
      },
      cases: {
        butter:
          "発酵バターが残り少なくなりました。仕入れ先2社を比べて、発注を準備します",
        cups: "カップの納品が1日遅れます。仕入れ先に新しい納品日を確認します",
        catering: "土曜日のケータリング注文。個数と受け取り時間を確認します",
        weekend: "過去4週間の売上から、週末の焼成計画を準備します",
      },
      memories: {
        butter: "バターの仕入れ先は、翌日分の注文を正午まで受け付けます。",
        weekend: "週末は、13:30にほうじ茶フィナンシェをもう1トレイ焼きます。",
        gift: "オーナーは、各ギフト箱に手書きのカードを入れることを望んでいます。",
        pies: "雨の日は、18:00を過ぎるとパイが売り切れます。",
        piesRevised:
          "雨の日は17:00を過ぎると、晴れの日は18:00を過ぎるとパイが売り切れます。",
        cream:
          "ひなた乳業は日曜日に生クリームを納品しません。週末分の生クリームは金曜日の正午までに発注してください。",
        allergen:
          "ナッツについて質問されたお客様には、記憶に頼って答えず、アレルゲン表をお渡しします。",
      },
    },
  }),
);

export const SOUS_CHEF: AgentDefinition = {
  agentDefinitionId: "agent_sous_chef",
  displayName: "Sous Chef",
  role: "merchant_operator",
  purpose: TEXT.sousChef.purpose,
  lifecycle: "active",
  currentRevision: {
    revision: 3,
    instructions: TEXT.sousChef.instructions,
    requestedCapabilities: [
      "commerce.entity_plane.context",
      "commerce.action.propose",
    ],
    skillRefs: [{ skillId: "skill_opening", revision: 1 }],
    contentDigest: "demo_sous_chef",
  },
};

export const PURCHASING: AgentDefinition = {
  agentDefinitionId: "agent_purchasing",
  displayName: TEXT.purchasing.name,
  role: TEXT.purchasing.role,
  purpose: TEXT.purchasing.purpose,
  lifecycle: "active",
  currentRevision: {
    revision: 1,
    instructions: TEXT.purchasing.instructions,
    requestedCapabilities: ["commerce.entity_plane.context"],
    skillRefs: [],
    contentDigest: "demo_purchasing",
  },
};

export const MENU_AGENT: AgentDefinition = {
  agentDefinitionId: "agent_menus",
  displayName: TEXT.menus.name,
  role: TEXT.menus.role,
  purpose: TEXT.menus.purpose,
  lifecycle: "active",
  currentRevision: {
    revision: 1,
    instructions: TEXT.menus.instructions,
    requestedCapabilities: [
      "commerce.entity_plane.context",
      "commerce.action.propose",
    ],
    skillRefs: [],
    contentDigest: "demo_menus",
  },
};

function installation(agent: AgentDefinition, areaId: string) {
  return {
    installationId: `installation_${agent.agentDefinitionId}`,
    agentDefinitionId: agent.agentDefinitionId,
    definitionRevision: agent.currentRevision.revision,
    policyRevision: 1,
    grantedCapabilities: agent.currentRevision.requestedCapabilities,
    lifecycle: "active" as const,
    areaAssignments: [{ areaId, responsibility: agent.purpose, scopeIds: [] }],
  };
}

function schedule(
  bindingId: string,
  agent: AgentDefinition,
  areaId: string,
  timeOfDay: string,
  instructionBody: string,
): AgentOperationsSnapshot["scheduleBindings"][number] {
  return {
    bindingId,
    areaId,
    scopeIds: [],
    installationId: `installation_${agent.agentDefinitionId}`,
    spec: { cadence: "daily", timeOfDay, timezone: "Asia/Tokyo" },
    enabled: true,
    instructionBody,
    revision: 1,
  };
}

function activeCase(
  caseId: string,
  purpose: string,
  lifecycle: "open" | "waiting",
  work: "running" | "settled",
): AgentOperationsSnapshot["activeCases"][number] {
  return {
    caseId,
    pinnedOrganisationId: ORGANISATION_ID,
    purpose,
    revision: 2,
    lifecycle,
    assignments: [
      {
        assignmentId: `assignment_${caseId}`,
        sessionId: `session_${caseId}`,
        lifecycle: work,
      },
    ],
    outputs:
      work === "running"
        ? { pending: 1, settled: 0 }
        : { pending: 0, settled: 1 },
  };
}

function operations(): AgentOperationsSnapshot {
  return {
    ...EMPTY_AGENT_OPERATIONS_SNAPSHOT,
    areas: [
      {
        areaId: "area_shop",
        name: TEXT.shop.name,
        purpose: TEXT.shop.purpose,
        lifecycle: "active",
      },
      {
        areaId: "area_purchasing",
        name: TEXT.purchasingArea.name,
        purpose: TEXT.purchasingArea.purpose,
        lifecycle: "active",
      },
    ],
    definitions: [SOUS_CHEF, PURCHASING, MENU_AGENT],
    installations: [
      installation(SOUS_CHEF, "area_shop"),
      installation(PURCHASING, "area_purchasing"),
      installation(MENU_AGENT, "area_shop"),
    ],
    skills: [
      {
        skillId: "skill_opening",
        title: TEXT.opening.title,
        lifecycle: "published",
        sensitivity: "ordinary",
        currentRevision: {
          revision: 1,
          markdownBody: TEXT.opening.body,
          contentDigest: "demo_opening",
        },
      },
    ],
    scheduleBindings: [
      schedule(
        "schedule_opening",
        SOUS_CHEF,
        "area_shop",
        "06:30",
        TEXT.schedules.opening,
      ),
      schedule(
        "schedule_closing",
        SOUS_CHEF,
        "area_shop",
        "19:15",
        TEXT.schedules.closing,
      ),
      schedule(
        "schedule_deliveries",
        PURCHASING,
        "area_purchasing",
        "09:00",
        TEXT.schedules.deliveries,
      ),
    ],
    activeCases: [
      activeCase("case_butter", TEXT.cases.butter, "open", "running"),
      activeCase("case_cups", TEXT.cases.cups, "waiting", "settled"),
      activeCase("case_catering", TEXT.cases.catering, "waiting", "settled"),
      activeCase("case_weekend", TEXT.cases.weekend, "open", "settled"),
    ],
  };
}

/** The record that a memory or an eval of `id` comes from. */
export function evidenceOf(id: string) {
  return {
    kind: "operator_instruction",
    caseId: `case_memory_${id}`,
    entryId: `trigger:trigger_${id}`,
    digest: "d".repeat(64),
  } as const;
}

export function agentOf(id: string) {
  return {
    kind: "agent",
    caseId: evidenceOf(id).caseId,
    assignmentId: `assignment_${id}`,
    sessionId: `session_${id}`,
  } as const;
}

export function acceptedAt(id: string, at: number) {
  return {
    kind: "accepted",
    acceptance: {
      reviewerPersonId: "person_demo_owner",
      commandId: `command_${id}`,
      decidedAt: at + HOUR,
    },
  } as const;
}

/**
 * A memory in use. With `candidate`, the agent proposed a new text for it
 * some hours ago, and that text waits for a review.
 */
function memory(
  id: string,
  statement: string,
  memoryKind: "fact" | "preference" | "lesson",
  daysAgo: number,
  candidate?: Readonly<{ statement: string; hoursAgo: number }>,
): MemoryView {
  const evidence = evidenceOf(id);
  const at = Date.now() - daysAgo * DAY;
  const content = (text: string, from: number) => ({
    memoryKind,
    statement: text,
    applicability: { kind: "portal_chat" } as const,
    validity: {
      timezone: "UTC",
      effectiveFrom: new Date(from).toISOString().slice(0, 10),
      effectiveUntil: null,
      dependsOn: [evidence],
    },
    evidence: [evidence],
    sourceCaseId: evidence.caseId,
    proposedBy: agentOf(id),
  });
  const first = {
    ...content(statement, at),
    revision: 1,
    proposedAt: at,
    ...acceptedAt(id, at),
  };
  if (candidate === undefined)
    return { memoryId: `memory_${id}`, headRevision: 1, revisions: [first] };
  const proposedAt = Date.now() - candidate.hoursAgo * HOUR;
  return {
    memoryId: `memory_${id}`,
    headRevision: 2,
    revisions: [
      first,
      {
        ...content(candidate.statement, proposedAt),
        revision: 2,
        proposedAt,
        kind: "candidate",
      },
    ],
  };
}

/** A memory that the agent proposed and that nobody reviewed yet. */
function proposedMemory(
  id: string,
  statement: string,
  memoryKind: "fact" | "preference" | "lesson",
  hoursAgo: number,
): MemoryView {
  const { revisions } = memory(id, statement, memoryKind, 0, {
    statement,
    hoursAgo,
  });
  const candidate = revisions[1];
  return {
    memoryId: `memory_${id}`,
    headRevision: 1,
    revisions: candidate === undefined ? [] : [{ ...candidate, revision: 1 }],
  };
}

function memories(): readonly MemoryView[] {
  return [
    memory("butter", TEXT.memories.butter, "fact", 18),
    memory("weekend", TEXT.memories.weekend, "lesson", 12),
    memory("gift", TEXT.memories.gift, "preference", 9),
    memory("pies", TEXT.memories.pies, "lesson", 4, {
      statement: TEXT.memories.piesRevised,
      hoursAgo: 5,
    }),
    proposedMemory("cream", TEXT.memories.cream, "fact", 3),
    proposedMemory("allergen", TEXT.memories.allergen, "lesson", 20),
  ];
}

export const agentsArea: DemoArea = (request) => {
  if (!isRead(request)) return null;
  const { path } = request;
  switch (path) {
    case "/operations":
      return ok({ operations: operations() });
    case "/memories":
      return ok({ memories: memories() });
    case "/access-control/permission-requests":
      return {
        status: 200,
        body: { requests: [], mayDecide: true, heldOutputs: [] },
      };
    default:
      return /^\/operations\/[^/]+\/[^/]+\/revisions$/u.test(path)
        ? ok({ revisions: [] })
        : null;
  }
};
