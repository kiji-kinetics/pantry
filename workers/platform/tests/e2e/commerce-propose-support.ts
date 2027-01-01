import { exports } from "cloudflare:workers";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { commerceHeaders } from "./commerce-support";
import { ORGANISATION_ID } from "./slack-journey-support";

export const PROPOSE = "commerce.action.propose";

export async function propose(
  session: IssuedControlSession,
  action: object,
  attempt: string,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers = commerceHeaders(session);
  headers.set("idempotency-key", `propose-permission-${attempt}`);
  const response = await exports.default.fetch(
    `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce/actions`,
    { method: "POST", headers, body: JSON.stringify(action) },
  );
  return { status: response.status, body: await response.json() };
}
