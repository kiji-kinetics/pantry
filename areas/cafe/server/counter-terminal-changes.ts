import { resolveCommerceMerchant } from "@kiji-kinetics/area-commerce-contract/server/square-link";
import type {
  CommerceClientError,
  CommerceSquareDeviceCodeV1,
} from "@kiji-kinetics/commerce-client";
import {
  parseTerminalAssignment,
  terminalTargetDeviceId,
  type TerminalAssignment,
} from "@kiji-kinetics/commerce-contracts";
import {
  listIntegrationAccounts,
  type IntegrationAccount,
} from "@kiji-kinetics/connections/data/integration-account";
import type {
  TerminalConfigurationRequest,
  TerminalPairingReadback,
  TerminalPairingRequest,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  readTerminalConfiguration,
  SQUARE_SANDBOX_TEST_DEVICES,
  type SquareAccountChoice,
  type SquareLocationChoice,
  type TerminalConfiguration,
} from "./counter-terminals";
import {
  activateTerminalAssignment,
  readActiveTerminalAssignment,
} from "./data/terminal-assignment-store";
import { counterCollectionRefusal } from "./terminal-retirement";

/**
 * What gives a counter its card payments: a Square Terminal, the Square app on
 * a tablet, or a test device of the Square sandbox. The Counters & payments
 * page and the operations of a counter terminal call these functions (FND-12).
 */

const SQUARE_TERMINAL_ADAPTER_VERSION = "square_terminal@2026-08-19";
const SQUARE_POS_APP_ADAPTER_VERSION = "square_pos_app@1.3";

type CounterTerminalScope = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  now: number;
}>;

/** Why a counter did not change. Nothing changed for each of them. */
export type CounterTerminalRefusal =
  | "commerce_unavailable"
  | "commerce_system_missing"
  | "development_organisation_required"
  | "production_organisation_required"
  | "terminal_configuration_invalid"
  | "terminal_pairing_invalid"
  | "terminal_pairing_open"
  | "terminal_pairing_expired"
  | "integration_account_not_found"
  | "square_unavailable"
  | "square_request_refused"
  | "terminal_assignment_corrupt"
  | "terminal_assignment_conflict"
  | "terminal_collection_unresolved"
  | "terminal_collection_unverifiable";

type Refused = Readonly<{ code: CounterTerminalRefusal }>;

/** The terminal of a counter after a step. */
export type CounterTerminalAssigned = Readonly<{
  pantryLocationId: string;
  targetKind: TerminalAssignment["target"]["kind"];
  revision: number;
  /** False: the counter had this terminal already, and nothing was written. */
  changed: boolean;
}>;

type ReadyConfiguration = Variant<TerminalConfiguration, "ready">;

type CounterAccount = Readonly<{
  configuration: ReadyConfiguration;
  account: SquareAccountChoice;
  sourceAccount: IntegrationAccount;
}>;

const refuse = (code: CounterTerminalRefusal) =>
  ({ ok: false, error: { code } }) as const;

/** A test device of the Square sandbox takes the cards of one counter. */
export async function configureSandboxCounter(
  deps: CounterTerminalScope,
  selection: TerminalConfigurationRequest,
): Promise<Result<CounterTerminalAssigned, Refused>> {
  const base = await counterAccount(
    deps,
    selection.integrationAccountId,
    "development",
  );
  if (!base.ok) return base;
  const location = counterLocation(
    base.value,
    selection.pantryLocationId,
    selection.providerLocationId,
  );
  if (
    location === null ||
    !SQUARE_SANDBOX_TEST_DEVICES.some(
      (device) => device.testDeviceId === selection.testDeviceId,
    )
  )
    return refuse("terminal_configuration_invalid");
  return assignCounterTarget(deps, base.value, selection.pantryLocationId, {
    location,
    target: {
      kind: "sandbox_simulated",
      testDeviceId: selection.testDeviceId,
    },
    transport: "server_terminal",
    adapterVersion: SQUARE_TERMINAL_ADAPTER_VERSION,
    invalid: "terminal_configuration_invalid",
  });
}

/** The Square app on a tablet takes the cards of one counter. */
export async function assignSquarePosAppCounter(
  deps: CounterTerminalScope,
  selection: Readonly<{
    pantryLocationId: string;
    integrationAccountId: string;
    providerLocationId: string;
  }>,
): Promise<Result<CounterTerminalAssigned, Refused>> {
  const base = await counterAccount(
    deps,
    selection.integrationAccountId,
    "production",
  );
  if (!base.ok) return base;
  const location = counterLocation(
    base.value,
    selection.pantryLocationId,
    selection.providerLocationId,
  );
  if (location === null) return refuse("terminal_configuration_invalid");
  return assignCounterTarget(deps, base.value, selection.pantryLocationId, {
    location,
    target: { kind: "square_pos_app" },
    transport: "client_app_handoff",
    adapterVersion: SQUARE_POS_APP_ADAPTER_VERSION,
    invalid: "terminal_configuration_invalid",
  });
}

/**
 * Asks Square for the code that a person types on a Square Terminal. The
 * answer holds that code: only the page that shows it to this person gets it.
 */
export async function startCounterPairing(
  deps: CounterTerminalScope,
  request: TerminalPairingRequest,
  idempotencyKey: string,
): Promise<Result<TerminalPairingReadback, Refused>> {
  const paired = await pairingAccount(deps, request.integrationAccountId);
  if (!paired.ok) return paired;
  const location = counterLocation(
    paired.value,
    request.pantryLocationId,
    request.providerLocationId,
  );
  if (location === null) return refuse("terminal_pairing_invalid");
  const created = await paired.value.square.client.createSquareDeviceCode(
    paired.value.square.merchantId,
    {
      locationId: location.providerLocationId,
      name: request.deviceName,
      idempotencyKey,
    },
  );
  return created.ok
    ? { ok: true, value: pairingReadback(created.value, deps.now) }
    : refuse(providerRefusal(created.error));
}

/** The state of one pairing code, for the page that shows the code. */
export async function readCounterPairing(
  deps: CounterTerminalScope,
  pairing: Readonly<{ deviceCodeId: string; integrationAccountId: string }>,
): Promise<Result<TerminalPairingReadback, Refused>> {
  const paired = await pairingAccount(deps, pairing.integrationAccountId);
  if (!paired.ok) return paired;
  const read = await readPairingCode(paired.value, pairing.deviceCodeId);
  return read.ok
    ? { ok: true, value: pairingReadback(read.value.code, deps.now) }
    : read;
}

/** The Square Terminal that a person paired takes the cards of one counter. */
export async function activateCounterPairing(
  deps: CounterTerminalScope,
  pairing: Readonly<{
    deviceCodeId: string;
    pantryLocationId: string;
    integrationAccountId: string;
  }>,
): Promise<Result<CounterTerminalAssigned, Refused>> {
  const paired = await pairingAccount(deps, pairing.integrationAccountId);
  if (!paired.ok) return paired;
  const read = await readPairingCode(paired.value, pairing.deviceCodeId);
  if (!read.ok) return read;
  const { code, location } = read.value;
  const state = pairingReadback(code, deps.now).status;
  if (state !== "paired" || code.deviceId === null)
    return refuse(
      state === "expired"
        ? "terminal_pairing_expired"
        : "terminal_pairing_open",
    );
  if (
    !hasPantryLocation(
      paired.value.configuration,
      pairing.pantryLocationId,
      location.currency,
    )
  )
    return refuse("terminal_pairing_invalid");
  return assignCounterTarget(deps, paired.value, pairing.pantryLocationId, {
    location,
    target: { kind: "paired_physical", providerDeviceId: code.deviceId },
    transport: "server_terminal",
    adapterVersion: SQUARE_TERMINAL_ADAPTER_VERSION,
    invalid: "terminal_pairing_invalid",
  });
}

/** The Square account of a counter, in the environment that the step is for. */
async function counterAccount(
  { env, scope }: CounterTerminalScope,
  integrationAccountIdRaw: string,
  environment: "development" | "production",
): Promise<Result<CounterAccount, Refused>> {
  const configuration = await readTerminalConfiguration(env, scope);
  if (configuration.kind === "unavailable")
    return refuse("commerce_unavailable");
  if (configuration.kind === "blocked") return refuse(configuration.reason);
  if (configuration.environment !== environment)
    return refuse(`${environment}_organisation_required`);
  const account =
    configuration.squareAccounts.find(
      (choice) => choice.integrationAccountId === integrationAccountIdRaw,
    ) ?? null;
  const integrationAccountId = parseIntegrationAccountId(
    integrationAccountIdRaw,
  );
  if (account === null)
    return refuse(
      environment === "development"
        ? "terminal_configuration_invalid"
        : "integration_account_not_found",
    );
  const sourceAccount = integrationAccountId.ok
    ? ((
        await listIntegrationAccounts({
          db: scope.database,
          organisationId: scope.organisationId,
        })
      ).find(
        (candidate) =>
          candidate.integrationAccountId === integrationAccountId.value &&
          candidate.provider === "square" &&
          candidate.environment === environment &&
          candidate.lifecycle.kind === "active",
      ) ?? null)
    : null;
  return sourceAccount === null
    ? refuse("integration_account_not_found")
    : { ok: true, value: { configuration, account, sourceAccount } };
}

type PairingAccount = CounterAccount &
  Readonly<{
    square: NonNullable<Awaited<ReturnType<typeof resolveCommerceMerchant>>>;
  }>;

/** A pairing asks Square, so it needs the merchant of the Organisation too. */
async function pairingAccount(
  deps: CounterTerminalScope,
  integrationAccountIdRaw: string,
): Promise<Result<PairingAccount, Refused>> {
  const base = await counterAccount(
    deps,
    integrationAccountIdRaw,
    "production",
  );
  if (!base.ok) return base;
  const square = await resolveCommerceMerchant(
    deps.env,
    deps.scope,
    deps.scope.organisationId,
  );
  return square === null
    ? refuse("square_unavailable")
    : { ok: true, value: { ...base.value, square } };
}

function counterLocation(
  base: CounterAccount,
  pantryLocationId: string,
  providerLocationId: string,
): SquareLocationChoice | null {
  const location =
    base.account.locations.find(
      (choice) => choice.providerLocationId === providerLocationId,
    ) ?? null;
  return location !== null &&
    hasPantryLocation(base.configuration, pantryLocationId, location.currency)
    ? location
    : null;
}

function hasPantryLocation(
  configuration: ReadyConfiguration,
  pantryLocationId: string,
  currency: string,
): boolean {
  return configuration.pantryLocations.some(
    (location) =>
      location.pantryLocationId === pantryLocationId &&
      location.currency === currency,
  );
}

type NextTarget = Readonly<{
  location: SquareLocationChoice;
  target: TerminalAssignment["target"];
  transport: TerminalAssignment["transport"];
  adapterVersion: string;
  invalid: "terminal_configuration_invalid" | "terminal_pairing_invalid";
}>;

/**
 * Gives a counter its terminal. A counter that has this terminal already
 * stays as it is. A counter whose gateway terminal still collects a payment
 * keeps that terminal, so no payment loses its record.
 */
async function assignCounterTarget(
  deps: CounterTerminalScope,
  base: CounterAccount,
  pantryLocationId: string,
  next: NextTarget,
): Promise<Result<CounterTerminalAssigned, Refused>> {
  const { scope, now } = deps;
  const current = await readActiveTerminalAssignment(
    scope.database,
    scope.organisationId,
    pantryLocationId,
  );
  if (!current.ok && current.error.code === "terminal_assignment_corrupt")
    return refuse("terminal_assignment_corrupt");
  const account = {
    integrationAccountId: base.sourceAccount.integrationAccountId,
    providerAccountId: base.sourceAccount.providerAccountId,
    environment: base.sourceAccount.environment,
    capabilityRevision: Math.max(1, base.sourceAccount.updatedAt),
    country: next.location.country,
    currency: next.location.currency,
  };
  const assigned = (revision: number, changed: boolean) =>
    ({
      ok: true,
      value: {
        pantryLocationId,
        targetKind: next.target.kind,
        revision,
        changed,
      },
    }) as const;
  if (
    current.ok &&
    current.value.state.kind === "active" &&
    current.value.merchantId === base.configuration.merchantId &&
    current.value.providerLocationId === next.location.providerLocationId &&
    current.value.transport === next.transport &&
    current.value.adapterVersion === next.adapterVersion &&
    current.value.target.kind === next.target.kind &&
    terminalTargetDeviceId(current.value.target) ===
      terminalTargetDeviceId(next.target) &&
    current.value.account.integrationAccountId ===
      account.integrationAccountId &&
    current.value.account.providerAccountId === account.providerAccountId &&
    current.value.account.environment === account.environment &&
    current.value.account.capabilityRevision === account.capabilityRevision &&
    current.value.account.country === account.country &&
    current.value.account.currency === account.currency
  )
    return assigned(current.value.revision, false);
  if (current.ok) {
    const refusal = await counterCollectionRefusal(
      {
        env: deps.env,
        scope,
        organisationId: scope.organisationId,
        pantryLocationId,
      },
      current.value,
    );
    if (refusal !== null) return refuse(refusal);
  }
  const revision = current.ok ? current.value.revision + 1 : 1;
  const assignment = parseTerminalAssignment({
    assignmentId: `terminal_assignment_${crypto.randomUUID()}`,
    organisationId: scope.organisationId,
    merchantId: base.configuration.merchantId,
    pantryLocationId,
    account,
    providerLocationId: next.location.providerLocationId,
    target: next.target,
    transport: next.transport,
    adapterVersion: next.adapterVersion,
    revision,
    state: { kind: "active" },
  });
  if (!assignment.ok) return refuse(next.invalid);
  const activated = await activateTerminalAssignment({
    db: scope.database,
    organisationId: scope.organisationId,
    assignment: assignment.value,
    now,
  });
  return activated.ok
    ? assigned(revision, true)
    : refuse(
        activated.error.code === "terminal_assignment_corrupt"
          ? "terminal_assignment_corrupt"
          : "terminal_assignment_conflict",
      );
}

async function readPairingCode(
  paired: PairingAccount,
  deviceCodeId: string,
): Promise<
  Result<
    Readonly<{
      code: CommerceSquareDeviceCodeV1;
      location: SquareLocationChoice;
    }>,
    Refused
  >
> {
  const read = await paired.square.client.readSquareDeviceCode(
    paired.square.merchantId,
    deviceCodeId,
  );
  if (!read.ok) return refuse(providerRefusal(read.error));
  const location =
    paired.account.locations.find(
      (choice) => choice.providerLocationId === read.value.locationId,
    ) ?? null;
  return location === null
    ? refuse("terminal_pairing_invalid")
    : { ok: true, value: { code: read.value, location } };
}

function pairingReadback(
  code: CommerceSquareDeviceCodeV1,
  now: number,
): TerminalPairingReadback {
  const lapsed = code.pairBy !== null && Date.parse(code.pairBy) <= now;
  return {
    deviceCodeId: code.deviceCodeId,
    code: code.code,
    providerLocationId: code.locationId,
    pairBy: code.pairBy,
    status:
      code.status === "PAIRED"
        ? "paired"
        : code.status === "EXPIRED" || lapsed
          ? "expired"
          : "open",
  };
}

function providerRefusal(
  error: CommerceClientError,
): "square_unavailable" | "square_request_refused" {
  return error.kind !== "http" || error.status >= 500
    ? "square_unavailable"
    : "square_request_refused";
}
