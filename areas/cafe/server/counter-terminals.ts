import type {
  PointOfSaleConfiguration,
  TerminalAssignment,
} from "@kiji-kinetics/commerce-contracts";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import {
  counterCardBlock,
  type CounterCardBlock,
} from "@kiji-kinetics/control-api";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { TerminalOperationsReadback } from "@kiji-kinetics/area-cafe-contract/server/cafe-services";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { resolveCommerceMerchant } from "@kiji-kinetics/area-commerce-contract/server/square-link";
import { resolveOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import {
  listIntegrationAccounts,
  type IntegrationAccount,
} from "@kiji-kinetics/connections/data/integration-account";
import { listProviderResourcePage } from "@kiji-kinetics/connections/data/provider-resource";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  readTerminalCounter,
  readTerminalOperations,
} from "./data/terminal-operations-readback";

/*
 * The card terminals of the shop's counters, as Settings › Terminals shows
 * them: the counters that take cards, and what a new counter needs.
 */

/** The counters, with the Square locations that Commerce has linked. */
export async function readCounterTerminals(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<TerminalOperationsReadback> {
  const merchant = await resolveCommerceMerchant(
    env,
    scope,
    scope.organisationId,
  );
  return readTerminalOperations({
    db: scope.database,
    organisationId: scope.organisationId,
    now,
    linkedLocationIds:
      merchant === null
        ? new Set()
        : await readLinkedSquareLocations(merchant.client, merchant.merchantId),
  });
}

/**
 * The Square locations that Commerce takes card payments for. When Commerce
 * does not answer, no location counts as linked.
 */
async function readLinkedSquareLocations(
  client: Pick<CommerceAdminClient, "listPaymentAccounts">,
  merchantId: string,
): Promise<ReadonlySet<string>> {
  const accounts = await client.listPaymentAccounts(merchantId);
  const linked = new Set<string>();
  if (accounts.ok)
    for (const account of accounts.value.accounts)
      if (account.provider === "square") linked.add(account.locationId);
  return linked;
}

/**
 * Why the counter of one assignment cannot take a card now, or null. A
 * terminal on the shop gateway needs no Square account, so this asks Commerce
 * only for a Square terminal.
 */
export async function readCounterCardBlock(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    client: Pick<CommerceAdminClient, "listPaymentAccounts">;
    merchantId: string;
  }>,
  assignment: TerminalAssignment,
): Promise<CounterCardBlock | null> {
  const linked =
    assignment.target.kind === "lan_gateway_device"
      ? new Set<string>()
      : await readLinkedSquareLocations(input.client, input.merchantId);
  return counterCardBlock(
    await readTerminalCounter(
      input.db,
      input.organisationId,
      assignment,
      linked,
    ),
  );
}

export type TerminalConfiguration =
  | Readonly<{ kind: "blocked"; reason: "commerce_system_missing" }>
  | Readonly<{
      kind: "ready";
      merchantId: string;
      /**
       * A development organisation binds Sandbox test devices; a production
       * one pairs physical Terminals.
       */
      environment: "development" | "production";
      pantryLocations: readonly PantryLocationChoice[];
      squareAccounts: readonly SquareAccountChoice[];
      testDevices: readonly SandboxTestDevice[];
    }>
  /** Commerce did not answer. */
  | Readonly<{ kind: "unavailable" }>;

export type SquareAccountChoice = Readonly<{
  integrationAccountId: string;
  providerAccountId: string;
  displayName: string;
  locations: readonly SquareLocationChoice[];
}>;

type PantryLocationChoice = Readonly<{
  pantryLocationId: string;
  currency: string;
  supportedItems: readonly Readonly<{
    variantId: string;
    maxQuantityPerLine: number;
  }>[];
}>;

export type SquareLocationChoice = Readonly<{
  providerLocationId: string;
  displayName: string;
  country: string;
  currency: string;
}>;

type SandboxTestDevice = Readonly<{
  testDeviceId: string;
  label: string;
  expectedOutcome: "success" | "buyer_cancel" | "timeout";
}>;

export const SQUARE_SANDBOX_TEST_DEVICES: readonly SandboxTestDevice[] = [
  {
    testDeviceId: "9fa747a2-25ff-48ee-b078-04381f7c828f",
    label: "Successful payment",
    expectedOutcome: "success",
  },
  {
    testDeviceId: "841100b9-ee60-4537-9bcf-e30b2ba5e215",
    label: "Buyer cancels",
    expectedOutcome: "buyer_cancel",
  },
  {
    testDeviceId: "0a956d49-619a-4530-8e5e-8eac603ffc5e",
    label: "Checkout times out",
    expectedOutcome: "timeout",
  },
];

/**
 * What the shop has to take card payments at a counter: the places with a
 * counter policy, and the Square accounts with their locations. It writes
 * nothing and asks Square for nothing.
 */
export async function readTerminalConfiguration(
  env: Env,
  scope: OrganisationExecutionScope,
): Promise<TerminalConfiguration> {
  const organisationId = scope.organisationId;
  const environment = await readOrganisationEnvironment(
    scope.database,
    organisationId,
  );
  if (environment === null)
    return { kind: "blocked", reason: "commerce_system_missing" };
  const binding = await resolveOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId,
    environment,
  });
  if (!binding.ok)
    return { kind: "blocked", reason: "commerce_system_missing" };
  const client = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: String(organisationId),
  });
  if (client === null) return { kind: "unavailable" };
  const policies = await client.listPointOfSaleConfigurations(
    binding.value.merchantId,
  );
  if (!policies.ok) return { kind: "unavailable" };
  const accounts = await listIntegrationAccounts({
    db: scope.database,
    organisationId,
  });
  return {
    kind: "ready",
    merchantId: binding.value.merchantId,
    environment,
    pantryLocations: policies.value.map(pointOfSaleLocation),
    squareAccounts: await readSquareAccountChoices(
      scope.database,
      organisationId,
      accounts,
      environment,
    ),
    testDevices:
      environment === "development" ? SQUARE_SANDBOX_TEST_DEVICES : [],
  };
}

function pointOfSaleLocation(
  policy: PointOfSaleConfiguration,
): PantryLocationChoice {
  return {
    pantryLocationId: policy.pantryLocationId,
    currency: policy.currency,
    supportedItems: policy.supportedItems,
  };
}

async function readSquareAccountChoices(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  accounts: readonly IntegrationAccount[],
  environment: "development" | "production",
): Promise<readonly SquareAccountChoice[]> {
  const choices: SquareAccountChoice[] = [];
  for (const account of accounts) {
    if (
      account.provider !== "square" ||
      account.environment !== environment ||
      account.lifecycle.kind !== "active"
    )
      continue;
    const page = await listProviderResourcePage({
      db,
      organisationId,
      integrationAccountId: account.integrationAccountId,
      query: "",
      cursor: null,
      now: Date.now(),
    });
    const locations: SquareLocationChoice[] = [];
    if (page.ok) {
      for (const resource of page.value.resources) {
        const location = squareLocationChoice(resource);
        if (location !== null) locations.push(location);
      }
    }
    choices.push({
      integrationAccountId: account.integrationAccountId,
      providerAccountId: account.providerAccountId,
      displayName: account.displayName,
      locations,
    });
  }
  return choices;
}

function squareLocationChoice(
  resource: Readonly<{
    provider_resource_id: string;
    display_label: string;
    access_state: "accessible" | "inaccessible";
    provider_revision: string;
    resource_kind: string;
  }>,
): SquareLocationChoice | null {
  if (
    resource.resource_kind !== "payment_location" ||
    resource.access_state !== "accessible"
  ) {
    return null;
  }
  const match =
    /^square-location:[^:]+:([A-Z]{2}):([A-Z]{3}):payments-enabled$/u.exec(
      resource.provider_revision,
    );
  return match === null || match[1] === undefined || match[2] === undefined
    ? null
    : {
        providerLocationId: resource.provider_resource_id,
        displayName: resource.display_label,
        country: match[1],
        currency: match[2],
      };
}
