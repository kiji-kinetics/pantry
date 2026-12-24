import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { authorizeSupportAdmin } from "@kiji-kinetics/control/worker/support-role";
import type { Env } from "@kiji-kinetics/kernel/env";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { aiBalanceView } from "../../views/ai-balance-view";
import {
  openOrganisationAiWallet,
  parseWalletOpening,
} from "../../wallet/open-wallet";

/**
 * Kiji staff open the wallet of a shop from before the sale: `PUT { currency
 * }`. Before that, the shop uses Kiji AI for free and nothing stops it. A newer
 * shop gets its wallet by itself (`wallet/shop-wallet.ts`).
 */
export type OperatorAiWalletRoute = Readonly<{
  kind: "operatorAiWallet";
  organisationIdRaw: string;
}>;

const PATH = /^\/v1\/control\/operator\/organisations\/([^/]+)\/ai-wallet$/u;

export function matchOperatorAiWalletRoute(
  pathname: string,
): OperatorAiWalletRoute | null {
  const match = PATH.exec(pathname);
  return match?.[1] === undefined
    ? null
    : { kind: "operatorAiWallet", organisationIdRaw: match[1] };
}

export async function handleOperatorAiWalletRoute(
  request: Request,
  env: Env,
  route: OperatorAiWalletRoute,
): Promise<Response> {
  if (request.method !== "PUT") return controlError("method_not_allowed", 405);
  const authorized = await authorizeSupportAdmin(request, env, true);
  if (!authorized.ok) return authorized.response;
  const organisationId = parseOrganisationId(route.organisationIdRaw);
  if (!organisationId.ok) return controlError("organisation_not_found", 404);
  const body = await readJsonRecord(request);
  const currency = body.ok ? parseWalletOpening(body.value) : null;
  if (currency === null) return controlError("ai_wallet_invalid", 422);
  const scope = await OrganisationExecutionScope.resolve(
    env,
    organisationId.value,
  );
  if (!scope.ok) return controlError(scope.error.code, 409);
  const opened = await openOrganisationAiWallet({
    env,
    scope: scope.value,
    currency,
    openedBy: authorized.userId,
    now: Date.now(),
  });
  if (!opened.ok)
    return controlError(
      opened.error.code,
      opened.error.code === "ai_wallet_unavailable" ? 503 : 409,
    );
  return controlJson({ kind: "success", ...aiBalanceView(opened.value) });
}
