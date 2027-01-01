import type { Env } from "@kiji-kinetics/kernel/env";
import { prepareControlMutationReceipt } from "@kiji-kinetics/tenancy/data/control-mutation";
import {
  API_KEY_SELECTION_PROVIDER,
  isApiKeySelectionKind,
  parseOrganisationInferenceSelection,
  readOrganisationInferenceSelection,
  type ApiKeySelectionKind,
} from "../../../data/organisation-inference-selection";
import {
  parseModelApiKey,
  type ModelApiKey,
  type ModelKeyProvider,
} from "@kiji-kinetics/authority/credential-vault/index";
import {
  selectOrganisationModel,
  type ModelSelectionProblem,
} from "../../../models/select-organisation-model";
import {
  admitControlMutation,
  controlMutationIdentity,
  resolveMutationUser,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
  type JsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { hasExactKeys } from "@kiji-kinetics/std";

export async function handleOrganisationInference(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method === "GET") {
    const authorized = await authorizeOrganisationRequest(
      request,
      env,
      organisationIdRaw,
      "viewer",
      false,
    );
    if (!authorized.ok) return authorized.response;
    const selection = await readOrganisationInferenceSelection({
      db: authorized.executionScope.database,
      organisationId: authorized.organisationId,
    });
    return selection === null
      ? controlError("organisation_not_found", 404)
      : controlJson({
          ok: true,
          selection: selection.selection,
          configurationVersion: selection.configurationVersion,
        });
  }
  if (request.method !== "PUT") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (!body.ok) {
    return controlError("inference_selection_invalid", 422);
  }
  const choice = parseModelKeyChoice(body.value);
  if (choice === null) return controlError("inference_selection_invalid", 422);
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "configuration_versioned",
    route: `/v1/control/organisations/${authorized.organisationId}/inference`,
    operation: "organisation.inference.select",
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope } = admitted;
  const current = await readOrganisationInferenceSelection({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  });
  if (current === null) return controlError("organisation_not_found", 404);
  if (current.configurationVersion !== boundary.expectedConfigurationVersion) {
    return controlError("configuration_version_conflict", 409);
  }
  const identity = await resolveMutationUser(
    env,
    authorized.authenticated.session.userId,
  );
  if (identity instanceof Response) return identity;
  const now = Date.now();
  const mutationIdentity = await controlMutationIdentity(
    request,
    identity,
    now,
  );
  const selected = await selectOrganisationModel({
    env,
    scope: authorized.executionScope,
    selection: choice.selection,
    key: choice.key,
    expectedConfigurationVersion: boundary.expectedConfigurationVersion,
    selectedByUserId: identity.userId,
    now,
  });
  if (!selected.ok) return modelSelectionError(selected.error.code);
  const responseBody = {
    ok: true,
    selection: selected.value.selection,
    configurationVersion: selected.value.configurationVersion,
    receipt: {
      receipt_id: mutationIdentity.receiptId,
      organisation_id: authorized.organisationId,
    },
  };
  const session =
    authorized.executionScope.database.withSession("first-primary");
  await session.batch([
    prepareControlMutationReceipt(session, {
      scope,
      boundary,
      identity: mutationIdentity,
      responseStatus: 200,
      responseBody,
    }),
  ]);
  return controlJson(responseBody);
}

type ModelKeyChoice = Readonly<{
  selection: Readonly<{ kind: ApiKeySelectionKind }>;
  key: Readonly<{
    provider: ModelKeyProvider;
    apiKey: ModelApiKey<ModelKeyProvider>;
  }>;
}>;

function parseModelKeyChoice(body: JsonRecord): ModelKeyChoice | null {
  const selection = parseOrganisationInferenceSelection(body.selection);
  if (!selection.ok || !hasExactKeys(body, ["selection", "apiKey"]))
    return null;
  const { kind } = selection.value;
  if (!isApiKeySelectionKind(kind)) return null;
  const provider = API_KEY_SELECTION_PROVIDER[kind];
  const apiKey = parseModelApiKey(provider, body.apiKey);
  return apiKey.ok
    ? { selection: { kind }, key: { provider, apiKey: apiKey.value } }
    : null;
}

function modelSelectionError(code: ModelSelectionProblem): Response {
  if (code === "organisation_not_found") return controlError(code, 404);
  return controlError(code, code.endsWith("_store_failed") ? 502 : 409);
}
