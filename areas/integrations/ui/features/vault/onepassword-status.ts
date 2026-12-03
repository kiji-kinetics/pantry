import React from "react";
import {
  parseVaultStoreSummary,
  type VaultStoreSummary,
} from "@kiji-kinetics/control-api";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { vaultStorePath } from "@kiji-kinetics/control/portal/control-paths";
import { integrationsMessages } from "../integrations/integrations-messages";

/**
 * The 1Password card's status on Integrations (Plan 79). It reads where the
 * Vault keeps its items from Pantry alone, so a page visit never calls
 * 1Password. The card's panel, which lists items and talks to 1Password,
 * loads only when someone opens the card.
 */
export type OnePasswordStatusState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; store: VaultStoreSummary }>;

export type OnePasswordStatus = Readonly<{
  state: OnePasswordStatusState;
  reload: () => Promise<void>;
}>;

export function useOnePasswordStatus(
  organisationId: string,
): OnePasswordStatus {
  const [state, setState] = React.useState<OnePasswordStatusState>({
    kind: "loading",
  });
  const reload = React.useCallback(async (): Promise<void> => {
    try {
      const store = parseVaultStoreSummary(
        await controlRead(vaultStorePath(organisationId)),
      );
      setState(store === null ? { kind: "failed" } : { kind: "ready", store });
    } catch {
      setState({ kind: "failed" });
    }
  }, [organisationId]);
  React.useEffect(() => {
    void reload();
  }, [reload]);
  return { state, reload };
}

export function onePasswordStatusLabel(
  state: OnePasswordStatusState,
): Readonly<{ kind: "attention" | "connected" | "idle"; label: string }> {
  const shared = integrationsMessages();
  if (state.kind === "loading") return { kind: "idle", label: shared.loading };
  if (state.kind === "failed")
    return { kind: "attention", label: shared.unavailable };
  return state.store.kind === "onepassword"
    ? { kind: "connected", label: shared.connected }
    : { kind: "idle", label: shared.notConnected };
}
