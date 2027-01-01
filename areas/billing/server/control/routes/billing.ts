import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { readBillingView } from "../../views/billing-view";

export type BillingRoute = Readonly<{
  kind: "billing";
  organisationIdRaw: string;
}>;

const BILLING_PATH = /^\/v1\/control\/organisations\/([^/]+)\/billing$/u;

export function matchBillingRoute(pathname: string): BillingRoute | null {
  const match = BILLING_PATH.exec(pathname);
  if (match?.[1] === undefined) return null;
  try {
    return {
      kind: "billing",
      organisationIdRaw: decodeURIComponent(match[1]),
    };
  } catch {
    return null;
  }
}

export async function handleBillingRoute(
  request: Request,
  env: Env,
  route: BillingRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    false,
  );
  if (!authorized.ok) return authorized.response;
  try {
    const view = await readBillingView({
      env,
      scope: authorized.executionScope,
      reader: authorized,
      now: Date.now(),
    });
    return view.ok
      ? controlJson({ ok: true, value: view.value })
      : controlError(view.error.code, 409);
  } catch {
    return controlError("billing_unavailable", 503);
  }
}
