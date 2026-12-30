import { describe, expect, it } from "vitest";

import {
  readTerminalOperations,
  type TerminalReadTransport,
} from "@kiji-kinetics/area-cafe/ui/features/terminals/api";

const ORGANISATION = "organisation_1";
const PATH = `/v1/control/organisations/${ORGANISATION}/commerce/terminal-operations`;

function assignment(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    assignmentId: "terminal_assignment_1",
    revision: 2,
    merchantId: "merchant_1",
    integrationAccountId: "integration_square",
    capabilityRevision: 7,
    capabilityCurrent: true,
    providerLocationId: "provider_location_1",
    targetKind: "paired_physical",
    deviceId: "device_1",
    adapterVersion: "square_terminal@2026-08-19",
    environment: "production",
    healthIsObservable: true,
    ...overrides,
  };
}

function operations(counters: readonly unknown[]): Record<string, unknown> {
  return {
    ok: true,
    terminalOperations: {
      schemaVersion: "pantry.terminal-operations.v2",
      organisationId: ORGANISATION,
      generatedAt: new Date(5).toISOString(),
      counters,
      unreadableAssignments: 0,
    },
    configuration: { kind: "blocked", reason: "commerce_system_missing" },
  };
}

function counter(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    pantryLocationId: "pantry_location_1",
    blockedReason: null,
    assignment: assignment(),
    credentialHealth: "active",
    paymentsLinked: true,
    ...overrides,
  };
}

describe("Portal terminal-operations boundary", function terminalBoundarySuite() {
  it("parses a counter and whether Commerce takes its payments", async function parses() {
    const read: TerminalReadTransport = async (path) => {
      expect(path).toBe(PATH);
      return operations([counter({ paymentsLinked: false })]);
    };
    const parsed = await readTerminalOperations(ORGANISATION, read);
    expect(parsed.operations.counters).toHaveLength(1);
    expect(parsed.operations.counters[0]?.blockedReason).toBeNull();
    expect(parsed.operations.counters[0]?.paymentsLinked).toBe(false);
    expect(parsed.operations.counters[0]?.assignment.revision).toBe(2);
  });

  it("refuses a readback in a version it cannot read", async function versioned() {
    const read: TerminalReadTransport = async () => ({
      ok: true,
      terminalOperations: {
        ...(operations([]).terminalOperations as Record<string, unknown>),
        schemaVersion: "pantry.terminal-operations.v1",
      },
      configuration: { kind: "blocked", reason: "commerce_system_missing" },
    });
    await expect(readTerminalOperations(ORGANISATION, read)).rejects.toThrow(
      /version/u,
    );
  });

  it("refuses a counter carrying a field it does not model", async function exactKeys() {
    const read: TerminalReadTransport = async () =>
      operations([counter({ deviceHealth: "available" })]);
    await expect(readTerminalOperations(ORGANISATION, read)).rejects.toThrow(
      /fields are invalid/u,
    );
  });

  it("refuses a blocked reason it does not recognise", async function unknownReason() {
    const read: TerminalReadTransport = async () =>
      operations([counter({ blockedReason: "device_offline" })]);
    await expect(readTerminalOperations(ORGANISATION, read)).rejects.toThrow(
      /invalid/u,
    );
  });
});
