import type { MachineDefinition } from "@kiji-kinetics/std/state-machine";

export const PAID_RECEIPT_MACHINE = {
  name: "paid_receipt",
  owner: "areas/commerce/server/paid-receipt.ts",
  store: { table: "paid_receipt", key: "receipt_id", column: "state" },
  states: {
    pending: {
      kind: "initial",
      meaning:
        "The feed recorded the receipt and no attempt has an outcome yet.",
      exit: { kind: "due", reconciler: "paid_receipts", afterMs: 60_000 },
    },
    failed: {
      kind: "intermediate",
      meaning:
        "The last attempt did not reach Slack, for the stored reason. The next attempt waits from one minute, doubled to 15 minutes.",
      exit: { kind: "due", reconciler: "paid_receipts", afterMs: 15 * 60_000 },
    },
    sent: {
      kind: "terminal",
      meaning: "Slack has the receipt: the Connector delivered it once.",
    },
    abandoned: {
      kind: "terminal",
      meaning:
        "The Connector refused the receipt for good, or it was not sent within a day. Staff see the order in the queue.",
    },
  },
  transitions: [
    {
      event: "send",
      from: ["pending", "failed"],
      to: "sent",
      by: ["feed", "retry_pass"],
      guards: [],
    },
    {
      event: "fail",
      from: ["pending", "failed"],
      to: "failed",
      by: ["feed", "retry_pass"],
      guards: [],
    },
    {
      event: "refuse",
      from: ["pending", "failed"],
      to: "abandoned",
      by: ["feed", "retry_pass"],
      guards: [],
    },
    {
      event: "expire",
      from: ["pending", "failed"],
      to: "abandoned",
      by: ["retry_pass"],
      guards: ["lifetime_ended"],
    },
  ],
} as const satisfies MachineDefinition;
