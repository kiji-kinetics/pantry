import {
  EMPTY_AGENT_OPERATIONS_SNAPSHOT,
  type AgentDefinition,
  type AgentOperationsSnapshot,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { MemoryView } from "@kiji-kinetics/control-api";

import { isRead, ok, type DemoArea } from "./answers";
import { DAY, HOUR } from "./clock";
import { ORGANISATION_ID } from "./workspace";

/* The agents, their schedules and what they know, in the demo shop. */

const SOUS_CHEF: AgentDefinition = {
  agentDefinitionId: "agent_sous_chef",
  displayName: "Sous Chef",
  role: "merchant_operator",
  purpose:
    "Watches the counter and the stock, answers order questions, and prepares changes for review.",
  lifecycle: "active",
  currentRevision: {
    revision: 3,
    instructions:
      "Watch the counter stock. Propose a bake before a product runs out. Ask the owner before any price change.",
    requestedCapabilities: [
      "commerce.entity_plane.context",
      "commerce.action.propose",
    ],
    skillRefs: [{ skillId: "skill_opening", revision: 1 }],
    contentDigest: "demo_sous_chef",
  },
};

const PURCHASING: AgentDefinition = {
  agentDefinitionId: "agent_purchasing",
  displayName: "Purchasing agent",
  role: "Purchasing",
  purpose:
    "Reads supplier mail, follows each delivery, and drafts the replies for review.",
  lifecycle: "active",
  currentRevision: {
    revision: 1,
    instructions:
      "Match each supplier message to its purchase request. Draft a reply. A person sends it.",
    requestedCapabilities: ["commerce.entity_plane.context"],
    skillRefs: [],
    contentDigest: "demo_purchasing",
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
        name: "Shop",
        purpose: "Daily service and the counter",
        lifecycle: "active",
      },
      {
        areaId: "area_purchasing",
        name: "Purchasing",
        purpose: "Suppliers, deliveries and stock",
        lifecycle: "active",
      },
    ],
    definitions: [SOUS_CHEF, PURCHASING],
    installations: [
      installation(SOUS_CHEF, "area_shop"),
      installation(PURCHASING, "area_purchasing"),
    ],
    skills: [
      {
        skillId: "skill_opening",
        title: "Opening checklist",
        lifecycle: "published",
        sensitivity: "ordinary",
        currentRevision: {
          revision: 1,
          markdownBody:
            "Check the counter levels, the open orders and the deliveries of the day. Report what needs a person.",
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
        "Check the stock and the open orders before the shop opens.",
      ),
      schedule(
        "schedule_closing",
        SOUS_CHEF,
        "area_shop",
        "19:15",
        "Report the sales of the day, the unsold pieces and what to bake tomorrow.",
      ),
      schedule(
        "schedule_deliveries",
        PURCHASING,
        "area_purchasing",
        "09:00",
        "Compare the deliveries of today with the purchase requests.",
      ),
    ],
    activeCases: [
      activeCase(
        "case_butter",
        "Cultured butter is low: compare two suppliers and prepare the order",
        "open",
        "running",
      ),
      activeCase(
        "case_cups",
        "The cup delivery is one day late: ask the supplier for a new date",
        "waiting",
        "settled",
      ),
      activeCase(
        "case_catering",
        "Catering order for Saturday: confirm the pieces and the pickup time",
        "waiting",
        "settled",
      ),
      activeCase(
        "case_weekend",
        "Prepare the weekend bake plan from the last four weeks of sales",
        "open",
        "settled",
      ),
    ],
  };
}

function memory(
  id: string,
  statement: string,
  memoryKind: "fact" | "preference" | "lesson",
  daysAgo: number,
): MemoryView {
  const evidence = {
    kind: "operator_instruction",
    caseId: `case_memory_${id}`,
    entryId: `trigger:trigger_${id}`,
    digest: "d".repeat(64),
  } as const;
  const at = Date.now() - daysAgo * DAY;
  return {
    memoryId: `memory_${id}`,
    headRevision: 1,
    revisions: [
      {
        memoryKind,
        statement,
        applicability: { kind: "portal_chat" },
        validity: {
          timezone: "UTC",
          effectiveFrom: new Date(at).toISOString().slice(0, 10),
          effectiveUntil: null,
          dependsOn: [evidence],
        },
        evidence: [evidence],
        sourceCaseId: evidence.caseId,
        revision: 1,
        proposedBy: {
          kind: "agent",
          caseId: evidence.caseId,
          assignmentId: `assignment_${id}`,
          sessionId: `session_${id}`,
        },
        proposedAt: at,
        kind: "accepted",
        acceptance: {
          reviewerPersonId: "person_demo_owner",
          commandId: `command_${id}`,
          decidedAt: at + HOUR,
        },
      },
    ],
  };
}

function memories(): readonly MemoryView[] {
  return [
    memory(
      "butter",
      "The butter supplier takes orders for the next day until noon.",
      "fact",
      18,
    ),
    memory(
      "weekend",
      "On a weekend the shop bakes one more tray of houjicha financiers at 13:30.",
      "lesson",
      12,
    ),
    memory(
      "gift",
      "The owner wants a handwritten card in each gift box.",
      "preference",
      9,
    ),
    memory("pies", "Pies sell out after 18:00 on rainy days.", "lesson", 4),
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
    case "/evals":
      return ok({ evals: [] });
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
