import { describe, expect, it } from "vitest";

import { slackConversationAuthorityKind } from "@kiji-kinetics/surface-slack/server/case-command-message";

describe("ingress queue boundary", function ingressQueueSuite() {
  it("classifies only canonical Slack direct and shared channel prefixes", function classifiesSlackChannels() {
    expect(slackConversationAuthorityKind("D0DIRECT")).toBe(
      "direct_conversation",
    );
    expect(slackConversationAuthorityKind("C0CHANNEL")).toBe(
      "shared_conversation",
    );
    expect(slackConversationAuthorityKind("G0GROUP")).toBe(
      "shared_conversation",
    );
    expect(slackConversationAuthorityKind("X0UNKNOWN")).toBeNull();
  });
});
