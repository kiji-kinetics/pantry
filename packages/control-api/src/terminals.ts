/**
 * What the till should show for one counter sale, and what it may do next.
 *
 * The classification exists so the answer to "can I take this payment again?"
 * is computed in one place from the Checkout and its payment attempt, rather
 * than inferred separately by every surface that asks. Getting it wrong in the
 * permissive direction charges a customer twice.
 */
export type CounterSaleState =
  /** Rung up, nothing presented yet. */
  | "awaiting_collection"
  /** Presented on the terminal; the provider has not answered. */
  | "collecting"
  /**
   * Pantry does not know whether the provider took the money. This is not a
   * failure — it is the absence of an answer, and the only safe response is to
   * reconcile the original attempt rather than start another.
   */
  | "submission_unknown"
  /** The provider declined. A fresh collection is legitimate. */
  | "declined"
  /**
   * Money was taken but the Order has not been placed. The customer has paid;
   * the sale has to be completed or refunded, never re-collected.
   */
  | "captured_unplaced"
  /** Money taken and the Order placed. The sale is done. */
  | "complete"
  /** The quote expired before anything was collected. */
  | "expired";

export type TerminalBlockedReason = "assignment_retired";

export type TerminalConfigurationRequest = Readonly<{
  pantryLocationId: string;
  integrationAccountId: string;
  providerLocationId: string;
  testDeviceId: string;
}>;

/** Asks Square for a code that pairs a physical Terminal (production only). */
export type TerminalPairingRequest = Readonly<{
  pantryLocationId: string;
  integrationAccountId: string;
  providerLocationId: string;
  /** The name that Square shows for the device once it is paired. */
  deviceName: string;
}>;

/**
 * A pairing code as Square has it. The owner types `code` on a signed-out
 * Square Terminal before `pairBy`; a code past `pairBy` is expired.
 */
export type TerminalPairingReadback = Readonly<{
  deviceCodeId: string;
  code: string;
  providerLocationId: string;
  pairBy: string | null;
  status: "open" | "paired" | "expired";
}>;

/** Why a counter cannot take a card now. */
export type CounterCardBlock =
  TerminalBlockedReason | "square_not_connected" | "payments_not_linked";

/**
 * Why a counter cannot take a card now, or null when nothing that Pantry
 * knows stops it. The Register, the Terminals page and the reads of the agent
 * give this one answer. A terminal on the shop gateway has no Square account:
 * only a retired assignment blocks it, and the gateway reports its last
 * contact. A Square account that works with a warning still takes cards.
 */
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
  /** Why this counter cannot collect, or null when it can. */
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
    /**
     * False for a Sandbox simulation, which is not a provider device resource
     * and can therefore only ever report unknown health.
     */
    healthIsObservable: boolean;
  }>;
  credentialHealth:
    | "active"
    | "degraded"
    | "reauth_required"
    | "disabled"
    | "revoked"
    | "unavailable";
  /**
   * Whether Commerce takes this location's Square Terminal payments: the
   * merchant links the location in Commerce (Plan 80). A counter that is
   * not linked cannot collect, and it is reported, not hidden.
   */
  paymentsLinked: boolean;
}>;
