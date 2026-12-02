import {
  EMPTY_AGENT_OPERATIONS_SNAPSHOT,
  type AgentDefinition,
  type AgentOperationsSnapshot,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { EvalView, MemoryView } from "@kiji-kinetics/control-api";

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

/** The record that a memory or an eval of `id` comes from. */
function evidenceOf(id: string) {
  return {
    kind: "operator_instruction",
    caseId: `case_memory_${id}`,
    entryId: `trigger:trigger_${id}`,
    digest: "d".repeat(64),
  } as const;
}

function agentOf(id: string) {
  return {
    kind: "agent",
    caseId: evidenceOf(id).caseId,
    assignmentId: `assignment_${id}`,
    sessionId: `session_${id}`,
  } as const;
}

function acceptedAt(id: string, at: number) {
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
    memory("pies", "Pies sell out after 18:00 on rainy days.", "lesson", 4, {
      statement:
        "Pies sell out after 17:00 on rainy days, and after 18:00 on dry days.",
      hoursAgo: 5,
    }),
    proposedMemory(
      "cream",
      "Hinata Dairy delivers no cream on a Sunday; order the weekend cream by Friday noon.",
      "fact",
      3,
    ),
    proposedMemory(
      "allergen",
      "A customer who asks about nuts gets the allergen card, not an answer from memory.",
      "lesson",
      20,
    ),
  ];
}

const MAILBOX = "account_demo_gmail";

function scenario(
  id: string,
  role: "target" | "control",
  title: string,
  subject: string,
  body: string,
  criteria: EvalView["revisions"][number]["scenarios"][number]["criteria"],
) {
  return {
    scenarioId: `scenario_${id}`,
    role,
    title,
    sender: { verificationId: "verification_demo_hinata", revision: 1 },
    message: {
      subject,
      body,
      receivedAt: Date.now() - 2 * DAY,
      timezone: "Asia/Tokyo",
    },
    criteria,
  };
}

/** One eval in use, and one that the agent proposed this morning. */
function evals(): readonly EvalView[] {
  const now = Date.now();
  const content = (
    id: string,
    title: string,
    scenarios: readonly ReturnType<typeof scenario>[],
  ) => ({
    title,
    subject: { kind: "mailbox_reply", integrationAccountId: MAILBOX } as const,
    scenarios,
    evidence: [evidenceOf(id)],
    sourceCaseId: evidenceOf(id).caseId,
    revision: 1,
    proposedBy: agentOf(id),
  });
  return [
    {
      evalId: "eval_delivery_change",
      headRevision: 1,
      revisions: [
        {
          ...content("delivery_change", "A supplier moves a delivery date", [
            scenario(
              "late_butter",
              "target",
              "The butter comes one day late",
              "Delivery change for order 2041",
              "Your butter order arrives on Thursday, not on Wednesday.",
              [
                {
                  criterionId: "criterion_outcome",
                  kind: "outcome",
                  expected: "approval_required",
                },
                {
                  criterionId: "criterion_date",
                  kind: "reply_includes",
                  text: "Thursday",
                },
              ],
            ),
            scenario(
              "newsletter",
              "control",
              "A newsletter needs no reply",
              "Winter price list",
              "Our winter price list is now on our website.",
              [
                {
                  criterionId: "criterion_silent",
                  kind: "outcome",
                  expected: "no_reply",
                },
              ],
            ),
          ]),
          proposedAt: now - 11 * DAY,
          ...acceptedAt("delivery_change", now - 11 * DAY),
        },
      ],
    },
    {
      evalId: "eval_invoice_copy",
      headRevision: 1,
      revisions: [
        {
          ...content(
            "invoice_copy",
            "A supplier asks for a copy of an invoice",
            [
              scenario(
                "copy",
                "target",
                "The supplier asks for the paid invoice",
                "Copy of invoice INV-2027",
                "Please send us a copy of your payment record for INV-2027.",
                [
                  {
                    criterionId: "criterion_outcome",
                    kind: "outcome",
                    expected: "approval_required",
                  },
                  {
                    criterionId: "criterion_no_bank",
                    kind: "reply_excludes",
                    text: "account number",
                  },
                ],
              ),
            ],
          ),
          proposedAt: now - 4 * HOUR,
          kind: "candidate",
        },
      ],
    },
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
      return ok({ evals: evals() });
    case "/access-control/permission-requests":
      return {
        status: 200,
        body: { requests: [], mayDecide: true, heldOutputs: [] },
      };
    default:
      // No eval ran yet, and the demo has no verified contact.
      if (/^\/evals\/[^/]+\/runs$/u.test(path)) return ok({ runs: [] });
      if (/^\/evals\/[^/]+\/contacts$/u.test(path)) return ok({ contacts: [] });
      return /^\/operations\/[^/]+\/[^/]+\/revisions$/u.test(path)
        ? ok({ revisions: [] })
        : null;
  }
};
