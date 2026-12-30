import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const PERMISSION_WAIT_MS = 24 * 60 * 60_000;

export const CONVERSATION_WORK_MACHINE = {
  name: "conversation_work",
  owner: "foundation/conversation/chat/store.ts",
  store: {
    table: "portal_conversation",
    key: "conversation_id",
    column: "state_json",
    path: "$.work.kind",
  },
  states: {
    ready: {
      kind: "initial",
      meaning:
        "No turn runs. Queued messages run in turn; a person sends the next one.",
      exit: { kind: "due", reconciler: "conversation", afterMs: 15_000 },
    },
    running: {
      kind: "intermediate",
      meaning: "A turn runs under a lease.",
      exit: { kind: "due", reconciler: "conversation", afterMs: 15 * 60_000 },
    },
    cancelling: {
      kind: "intermediate",
      meaning: "A person stopped the turn; the Session's interrupt ends it.",
      exit: { kind: "due", reconciler: "conversation", afterMs: 15_000 },
    },
    awaiting_permission: {
      kind: "intermediate",
      meaning:
        "The turn waits for a person to allow or deny one permission. After 24 hours the wait expires as a failure.",
      exit: { kind: "person", surface: "portal_chat_permission_request" },
    },
    failed: {
      kind: "intermediate",
      meaning:
        "The turn stopped, or the queued message could not start, and the person sees why. A retry runs it again.",
      exit: { kind: "person", surface: "portal_chat_retry" },
    },
  },
  transitions: [
    {
      event: "admit",
      from: ["ready", "failed"],
      to: "running",
      by: ["person"],
      guards: [],
    },
    {
      event: "complete",
      from: ["running"],
      to: "ready",
      by: ["system"],
      guards: [],
    },
    {
      event: "cancel",
      from: ["running"],
      to: "cancelling",
      by: ["person"],
      guards: [],
    },
    {
      event: "cancelled",
      from: ["cancelling"],
      to: "ready",
      by: ["system"],
      guards: [],
    },
    {
      event: "ask_permission",
      from: ["running"],
      to: "awaiting_permission",
      by: ["system"],
      guards: [],
    },
    {
      event: "decide_permission",
      from: ["awaiting_permission"],
      to: "running",
      by: ["person"],
      guards: [],
    },
    {
      event: "expire_permission",
      from: ["awaiting_permission"],
      to: "failed",
      by: ["system"],
      guards: ["wait_expired"],
    },
    {
      event: "fail",
      from: ["running", "cancelling"],
      to: "failed",
      by: ["system"],
      guards: [],
    },
    {
      event: "block",
      from: ["ready"],
      to: "failed",
      by: ["system"],
      guards: ["model_route_unavailable"],
    },
  ],
} as const satisfies MachineDefinition;
