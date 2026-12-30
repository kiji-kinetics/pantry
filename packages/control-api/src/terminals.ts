export type CounterSaleState =
  | "awaiting_collection"
  | "collecting"
  | "submission_unknown"
  | "declined"
  | "captured_unplaced"
  | "complete"
  | "expired";

export type TerminalBlockedReason = "assignment_retired";

export type TerminalConfigurationRequest = Readonly<{
  pantryLocationId: string;
  integrationAccountId: string;
  providerLocationId: string;
  testDeviceId: string;
}>;

export type TerminalPairingRequest = Readonly<{
  pantryLocationId: string;
  integrationAccountId: string;
  providerLocationId: string;
  deviceName: string;
}>;

export type TerminalPairingReadback = Readonly<{
  deviceCodeId: string;
  code: string;
  providerLocationId: string;
  pairBy: string | null;
  status: "open" | "paired" | "expired";
}>;

export type CounterCardBlock =
  TerminalBlockedReason | "square_not_connected" | "payments_not_linked";

export function counterCardBlock(
  counter: TerminalCounterReadback,
): CounterCardBlock | null {
  if (counter.blockedReason !== null) return counter.blockedReason;
  if (counter.assignment.targetKind === "lan_gateway_device") return null;
  if (
    counter.credentialHealth !== "active" &&
    counter.credentialHealth !== "degraded"
  )
    return "square_not_connected";
  return counter.paymentsLinked ? null : "payments_not_linked";
}

export type TerminalCounterReadback = Readonly<{
  pantryLocationId: string;
  blockedReason: TerminalBlockedReason | null;
  assignment: Readonly<{
    assignmentId: string;
    revision: number;
    merchantId: string;
    integrationAccountId: string;
    capabilityRevision: number;
    capabilityCurrent: boolean;
    providerLocationId: string;
    targetKind:
      | "sandbox_simulated"
      | "paired_physical"
      | "lan_gateway_device"
      | "square_pos_app";
    deviceId: string;
    adapterVersion: string;
    environment: "development" | "production";
    healthIsObservable: boolean;
  }>;
  credentialHealth:
    | "active"
    | "degraded"
    | "reauth_required"
    | "disabled"
    | "revoked"
    | "unavailable";
  paymentsLinked: boolean;
}>;
