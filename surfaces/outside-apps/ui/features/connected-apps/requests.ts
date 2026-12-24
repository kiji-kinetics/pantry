import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { readOnPage } from "@kiji-kinetics/control/portal/page-read";
import {
  parseOutsideAppsView,
  type OutsideAppsView,
} from "@kiji-kinetics/control-api/portal/outside-apps";

/** The requests of Settings › Connected apps (MCP-01). */
export function readConnectedApps(
  organisationId: string,
  signal: AbortSignal,
): Promise<OutsideAppsView> {
  return readOnPage(
    organisationId,
    { id: "outside_apps.read", input: {} },
    parseOutsideAppsView,
    signal,
  );
}

/** One change of the section: the allow of the shop, or the end of a connection. */
export type ConnectedAppsChange =
  | Readonly<{ kind: "allow"; allowed: boolean }>
  | Readonly<{ kind: "disconnect"; connectionId: string }>;

export async function changeConnectedApps(
  organisationId: string,
  change: ConnectedAppsChange,
  idempotencyKey: string,
): Promise<void> {
  if (change.kind === "allow")
    await requestOperation(
      organisationId,
      "outside_apps.allow",
      { allowed: change.allowed },
      idempotencyKey,
    );
  else
    await requestOperation(
      organisationId,
      "outside_app.disconnect",
      { connectionId: change.connectionId },
      idempotencyKey,
    );
}
