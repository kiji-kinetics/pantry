import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import type {
  TerminalConfigurationRequest,
  TerminalCounterReadback,
  TerminalPairingReadback,
  TerminalPairingRequest,
} from "@kiji-kinetics/control-api";
import {
  type TerminalOperations,
  type TerminalOperationsView,
  parseOperationsEnvelope,
  parsePairingEnvelope,
} from "@kiji-kinetics/control-api/portal/terminals";
import type { CounterSaleOperationTransport } from "./counter-sale-api";

export type TerminalMutationTransport = (
  path: string,
  method: "POST",
  body: unknown,
  intent: string,
) => Promise<unknown>;

export type TerminalReadTransport = (path: string) => Promise<unknown>;

export async function readTerminalOperations(
  organisationId: string,
  read: TerminalReadTransport = controlRead,
): Promise<TerminalOperationsView> {
  return parseOperationsEnvelope(
    await read(terminalOperationsPath(organisationId)),
  );
}

/**
 * Sends one operation of a counter terminal (FND-12), then reads the counters
 * again: the answer of an operation holds the change, and not the page.
 */
async function changeCounter(
  organisationId: string,
  operation: string,
  input: unknown,
  operate: CounterSaleOperationTransport,
): Promise<TerminalOperationsView> {
  await operate(organisationId, operation, input, crypto.randomUUID());
  return readTerminalOperations(organisationId);
}

export function configureSandboxTerminal(
  organisationId: string,
  selection: TerminalConfigurationRequest,
  operate: CounterSaleOperationTransport,
): Promise<TerminalOperationsView> {
  return changeCounter(
    organisationId,
    "counter_terminal.sandbox_set",
    selection,
    operate,
  );
}

export async function startTerminalPairing(
  organisationId: string,
  request: TerminalPairingRequest,
  mutate: TerminalMutationTransport,
): Promise<TerminalPairingReadback> {
  const raw = await mutate(
    `${terminalOperationsPath(organisationId)}/pairings`,
    "POST",
    request,
    `terminal-pairing:${request.pantryLocationId}:${request.providerLocationId}:${Date.now()}`,
  );
  return parsePairingEnvelope(raw);
}

export async function readTerminalPairing(
  organisationId: string,
  deviceCodeId: string,
  integrationAccountId: string,
  read: TerminalReadTransport = controlRead,
): Promise<TerminalPairingReadback> {
  return parsePairingEnvelope(
    await read(
      `${terminalOperationsPath(organisationId)}/pairings/${encodeURIComponent(deviceCodeId)}?integrationAccountId=${encodeURIComponent(integrationAccountId)}`,
    ),
  );
}

export function activateTerminalPairing(
  organisationId: string,
  deviceCodeId: string,
  selection: Readonly<{
    pantryLocationId: string;
    integrationAccountId: string;
  }>,
  operate: CounterSaleOperationTransport,
): Promise<TerminalOperationsView> {
  return changeCounter(
    organisationId,
    "counter_terminal.pair",
    { ...selection, deviceCodeId },
    operate,
  );
}

export function assignSquarePosApp(
  organisationId: string,
  selection: Readonly<{
    pantryLocationId: string;
    integrationAccountId: string;
    providerLocationId: string;
  }>,
  operate: CounterSaleOperationTransport,
): Promise<TerminalOperationsView> {
  return changeCounter(
    organisationId,
    "counter_terminal.square_app_assign",
    selection,
    operate,
  );
}

export async function retireTerminalCounter(
  organisationId: string,
  counter: TerminalCounterReadback,
  operate: CounterSaleOperationTransport,
): Promise<TerminalOperations> {
  const view = await changeCounter(
    organisationId,
    "counter_terminal.retire",
    { pantryLocationId: counter.pantryLocationId },
    operate,
  );
  return view.operations;
}

function terminalOperationsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/terminal-operations`;
}
