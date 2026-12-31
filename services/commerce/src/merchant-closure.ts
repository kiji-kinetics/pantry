import {
  parseCommerceMerchantClosureV1Record,
  type CommerceMerchantClosureV1,
} from "@kiji-kinetics/commerce-contracts/records/api-access";

import type { ApiAccess } from "./api-access.ts";
import { merchantExists, type CommerceDatabase } from "./database.ts";
import type { SquareConnections } from "./payments/square/square-connection.ts";

export const CLOSED_MERCHANT_REFUSED_ROUTES: ReadonlySet<string> = new Set([
  "install_app",
  "create_webhook_subscription",
  "restart_webhook_subscription",
  "link_square_account",
  "connect_square",
  "link_komoju_account",
  "set_storefront_pickup_ahead",
  "set_storefront_delivery_schedule",
  "set_shop_location",
]);

export type MerchantClosureResult =
  | Readonly<{ kind: "closed"; closure: CommerceMerchantClosureV1 }>
  | Readonly<{ kind: "not_found" }>;

export async function closeMerchant(
  deps: Readonly<{
    database: CommerceDatabase;
    access: ApiAccess;
    squareConnections: SquareConnections | undefined;
    now: () => string;
  }>,
  merchantId: string,
): Promise<MerchantClosureResult> {
  const { database } = deps;
  const earlier = readClosure(database, merchantId);
  if (earlier !== undefined) return { kind: "closed", closure: earlier };
  if (!merchantExists(database, merchantId)) return { kind: "not_found" };
  let square: CommerceMerchantClosureV1["square"] = "none";
  if (
    database
      .prepare(
        "SELECT 1 AS present FROM square_connection WHERE merchant_id = ?",
      )
      .get<Readonly<{ present: number }>>(merchantId) !== undefined
  ) {
    const revoked = await deps.squareConnections
      ?.disconnect(merchantId)
      .catch(() => undefined);
    square = revoked?.kind === "ok" ? "revoked" : "forgotten";
  }
  return database.transaction((): MerchantClosureResult => {
    const again = readClosure(database, merchantId);
    if (again !== undefined) return { kind: "closed", closure: again };
    const closedAt = deps.now();
    const revokedCredentials = deps.access.revokeAll(merchantId, closedAt);
    database
      .prepare("DELETE FROM webhook_delivery WHERE merchant_id = ?")
      .run(merchantId);
    const removedWebhookSubscriptions = database
      .prepare("DELETE FROM webhook_subscription WHERE merchant_id = ?")
      .run(merchantId).changes;
    database
      .prepare("DELETE FROM square_payment_account WHERE merchant_id = ?")
      .run(merchantId);
    database
      .prepare("DELETE FROM square_connection WHERE merchant_id = ?")
      .run(merchantId);
    database
      .prepare("DELETE FROM komoju_payment_account WHERE merchant_id = ?")
      .run(merchantId);
    database
      .prepare("DELETE FROM storefront_pickup_ahead WHERE merchant_id = ?")
      .run(merchantId);
    database
      .prepare("DELETE FROM storefront_delivery_schedule WHERE merchant_id = ?")
      .run(merchantId);
    database
      .prepare("DELETE FROM shop_location WHERE merchant_id = ?")
      .run(merchantId);
    const closure: CommerceMerchantClosureV1 = {
      schemaVersion: "commerce.merchant-closure.v1",
      merchantId,
      closedAt,
      revokedCredentials,
      removedWebhookSubscriptions,
      square,
    };
    database
      .prepare(
        `INSERT INTO merchant_closure (merchant_id, closed_at, closure_json)
         VALUES (?, ?, ?)`,
      )
      .run(merchantId, closedAt, JSON.stringify(closure));
    return { kind: "closed", closure };
  });
}

function readClosure(
  database: CommerceDatabase,
  merchantId: string,
): CommerceMerchantClosureV1 | undefined {
  const row = database
    .prepare(
      "SELECT closure_json AS closureJson FROM merchant_closure WHERE merchant_id = ?",
    )
    .get<Readonly<{ closureJson: string }>>(merchantId);
  if (row === undefined) return undefined;
  const parsed = parseCommerceMerchantClosureV1Record(
    JSON.parse(row.closureJson),
  );
  if (!parsed.ok) throw new Error("A stored merchant closure is not valid");
  return parsed.value;
}
