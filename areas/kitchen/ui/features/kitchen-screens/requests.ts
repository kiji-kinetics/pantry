import {
  parseKitchenScreensView,
  type KitchenScreensView,
} from "@kiji-kinetics/control-api/portal/kitchen-screens";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { readOnPage } from "@kiji-kinetics/control/portal/page-read";

export function readKitchenScreens(
  organisationId: string,
  signal: AbortSignal,
): Promise<KitchenScreensView> {
  return readOnPage(
    organisationId,
    { id: "kitchen_screens.read", input: {} },
    parseKitchenScreensView,
    signal,
  );
}

export type KitchenScreensChange =
  | Readonly<{ kind: "pair"; code: string; name: string }>
  | Readonly<{ kind: "remove"; screenId: string }>;

export async function changeKitchenScreens(
  organisationId: string,
  change: KitchenScreensChange,
  idempotencyKey: string,
): Promise<void> {
  const [operation, input] =
    change.kind === "pair"
      ? (["pair", { code: change.code, name: change.name }] as const)
      : (["remove", { screenId: change.screenId }] as const);
  await requestOperation(
    organisationId,
    `kitchen_screen.${operation}`,
    input,
    idempotencyKey,
  );
}
