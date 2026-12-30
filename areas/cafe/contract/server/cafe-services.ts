import type { MenuScreenSummary } from "@kiji-kinetics/cafe-control-api";
import type { CommerceStorefrontClient } from "@kiji-kinetics/commerce-client";
import type { TerminalCounterReadback } from "@kiji-kinetics/control-api";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type {
  CounterRegisterDeps,
  CounterRegisterResult,
  CounterSaleView,
} from "./counter-sale";

export type TerminalOperationsReadback = Readonly<{
  schemaVersion: "pantry.terminal-operations.v2";
  organisationId: OrganisationId;
  generatedAt: string;
  counters: readonly TerminalCounterReadback[];
  unreadableAssignments: number;
}>;

export type TerminalOperationsRequest = Readonly<{
  db: OrganisationDatabase;
  organisationId: OrganisationId;
  now: number;
  linkedLocationIds: ReadonlySet<string>;
}>;

export type CafeShop = Readonly<{
  merchantId: string;
  buyer: CommerceStorefrontClient;
}>;

type ResolveCafeBuyer = (
  env: Env,
  organisationId: OrganisationId,
) => Promise<CafeShop | "no_merchant" | null>;

type ReadMenuScreenList = (
  env: Env,
  organisation: Pick<AuthorizedOrganisationRequest, "organisationId">,
) => Promise<readonly MenuScreenSummary[] | null>;

type ReadTerminalOperations = (
  input: TerminalOperationsRequest,
) => Promise<TerminalOperationsReadback>;

type ReadCounterSaleView = (
  deps: CounterRegisterDeps,
  checkoutId: string,
) => Promise<CounterRegisterResult<CounterSaleView>>;

export type CafeServices = Readonly<{
  readMenuScreenList: ReadMenuScreenList;
  readTerminalOperations: ReadTerminalOperations;
  readCounterSaleView: ReadCounterSaleView;
  resolveCafeBuyer: ResolveCafeBuyer;
}>;

export const cafeServices = definePort<CafeServices>("cafe_services");
