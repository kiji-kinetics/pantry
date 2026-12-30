/// <reference types="@cloudflare/workers-types" />

import { describe, expect, it } from "vitest";

import { parseSupplierPayoutQuery } from "@kiji-kinetics/surface-slack/server/supplier-payout-command";

function message(text: string, trigger: "message" | "edit" = "message") {
  return { trigger, text } as Parameters<typeof parseSupplierPayoutQuery>[0];
}

describe("supplier payout Slack surface", function slackPayoutSuite() {
  it("recognises a request for outstanding payouts", function recognises() {
    for (const text of [
      "show supplier payouts",
      "list outstanding supplier payouts",
      "what are the pending supplier payouts",
      "<@U123> please show supplier payouts",
    ]) {
      expect(parseSupplierPayoutQuery(message(text))).toEqual({
        kind: "outstanding",
      });
    }
  });

  it("recognises a request for one supplier", function perSupplier() {
    expect(
      parseSupplierPayoutQuery(message("show payouts for supplier_42")),
    ).toEqual({ kind: "supplier", supplierId: "supplier_42" });
  });

  it("recognises nothing that would move money", function readsOnly() {
    for (const text of [
      "approve supplier payouts",
      "send supplier payouts",
      "pay supplier_42",
      "cancel supplier payouts",
      "approve payout supplier_42",
    ]) {
      expect(parseSupplierPayoutQuery(message(text))).toBeNull();
    }
  });

  it("ignores unrelated talk that merely mentions payouts", function narrow() {
    for (const text of [
      "the supplier payouts doc is out of date",
      "did anyone look at payouts",
      "supplier payout",
    ]) {
      expect(parseSupplierPayoutQuery(message(text))).toBeNull();
    }
  });

  it("never treats an edit as a command", function noEdits() {
    expect(
      parseSupplierPayoutQuery(message("show supplier payouts", "edit")),
    ).toBeNull();
  });
});
