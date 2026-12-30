import type { MerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { CounterSale } from "@kiji-kinetics/control-api/portal/counter-sale";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type CounterSaleReadback = Readonly<{
  schemaVersion: "pantry.counter-sale.v1";
}> &
  Omit<CounterSale, "afterSale">;

type CommerceAdminClient = MerchantControlContext["client"];
type CommerceClientError = Extract<
  Awaited<ReturnType<CommerceAdminClient["readCounterSale"]>>,
  Readonly<{ ok: false }>
>["error"];
type CommerceResources = Extract<
  Awaited<ReturnType<CommerceAdminClient["readSnapshot"]>>,
  Readonly<{ ok: true }>
>["value"]["resources"];
type CommerceOrderV1 = CommerceResources["orders"][number];
type CommercePaymentV1 = CommerceResources["payments"][number];
type CommercePickupFulfillmentV1 = Extract<
  CommerceResources["fulfillments"][number],
  Readonly<{ kind: "pickup" }>
>;

type CounterSaleAfterSale = Readonly<{
  order: Readonly<{
    id: string;
    revision: number;
    state: CommerceOrderV1["lifecycle"]["state"];
  }>;
  payment: Readonly<{
    id: string;
    revision: number;
    state: CommercePaymentV1["lifecycle"]["state"];
  }>;
  fulfillment: Readonly<{
    id: string;
    revision: number;
    state: CommercePickupFulfillmentV1["lifecycle"]["state"];
  }>;
  refundState: "none" | "pending" | "completed" | "failed";
}>;

export type CounterSaleView = CounterSaleReadback &
  Readonly<{
    afterSale: CounterSaleAfterSale | null;
  }>;

export type CounterRegisterDeps = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  organisationId: OrganisationId;
  merchantId: string;
  client: CommerceAdminClient;
}>;

export type CounterRegisterFailure =
  | Readonly<{
      kind: "commerce";
      error: CommerceClientError;
      sent?: true;
    }>
  | Readonly<{
      kind: "error";
      code: string;
      status: number;
      extra?: Record<string, unknown>;
    }>;

export type CounterRegisterResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; failure: CounterRegisterFailure }>;
