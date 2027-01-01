import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveIntegrationAccount } from "@kiji-kinetics/connections/data/integration-account";
import { listProviderResourcePage } from "@kiji-kinetics/connections/data/provider-resource";
import { configuredValue } from "@kiji-kinetics/connections/provider-adapters/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { authorizeAccountRequest } from "./account-request";

export async function handleAccountResources(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  integrationAccountIdRaw: string,
): Promise<Response> {
  const target = await authorizeAccountRequest(
    request,
    env,
    organisationIdRaw,
    integrationAccountIdRaw,
    "GET",
    "viewer",
  );
  if (target instanceof Response) return target;
  const { authorized, integrationAccountId } = target;
  const account = await resolveIntegrationAccount({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId,
  });
  if (!account.ok) {
    return controlError(account.error.code, 404);
  }
  const url = new URL(request.url);
  const query = url.searchParams.get("query") ?? "";
  const cursor = url.searchParams.get("cursor");
  const page = await listProviderResourcePage({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId,
    query,
    cursor,
    now: Date.now(),
  });
  return page.ok
    ? controlJson({ kind: "success", page: page.value })
    : controlError(
        page.error.code,
        page.error.code === "provider_resource_query_invalid" ? 422 : 404,
      );
}

export async function handleAccountDrivePickerConfig(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  integrationAccountIdRaw: string,
): Promise<Response> {
  const target = await authorizeAccountRequest(
    request,
    env,
    organisationIdRaw,
    integrationAccountIdRaw,
    "GET",
    "admin",
  );
  if (target instanceof Response) return target;
  const { authorized, integrationAccountId } = target;
  const account = await resolveIntegrationAccount({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId,
  });
  if (!account.ok) return controlError(account.error.code, 404);
  if (
    account.value.provider !== "google_drive" ||
    account.value.lifecycle.kind !== "active"
  ) {
    return controlError("provider_account_ineligible", 409);
  }
  const clientId = configuredValue(env.GDRIVE_OAUTH_CLIENT_ID);
  const apiKey = configuredValue(env.GDRIVE_PICKER_API_KEY);
  const appId = configuredValue(env.GDRIVE_PICKER_APP_ID);
  if (clientId === null || apiKey === null || appId === null) {
    return controlError("google_drive_picker_unavailable", 503);
  }
  return controlJson({
    ok: true,
    config: {
      clientId,
      apiKey,
      appId,
      expectedPermissionId: account.value.providerAccountId,
      scope: "https://www.googleapis.com/auth/drive.file",
    },
  });
}
