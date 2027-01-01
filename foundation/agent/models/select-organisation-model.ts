import {
  storeOrganisationModelCredential,
  type ModelApiKey,
  type ModelKeyProvider,
} from "@kiji-kinetics/authority/credential-vault/index";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readOnboardingRow } from "@kiji-kinetics/tenancy/data/organisation-onboarding-row";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  modelSelectionIsClosed,
  selectOrganisationInferenceSelection,
  type OrganisationInferenceSelection,
} from "../data/organisation-inference-selection";
import {
  activationModelRouteError,
  resolveOrganisationModelRouteForSelection,
  type ActivationModelRouteError,
} from "./route";

export type ModelSelectionProblem =
  | "organisation_not_found"
  | "organisation_lifecycle_conflict"
  | "configuration_version_conflict"
  | `organisation_${ModelKeyProvider}_api_key_store_failed`
  | ActivationModelRouteError;

type ModelSelectionInput = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  selection: OrganisationInferenceSelection;
  now: number;
}>;

export async function modelSelectionProblem(
  { env, scope, selection, now }: ModelSelectionInput,
  storeKey: () => Promise<ModelSelectionProblem | null> = async () => null,
): Promise<ModelSelectionProblem | null> {
  const organisation = await readOnboardingRow(
    scope.database,
    scope.organisationId,
  );
  if (organisation === null) return "organisation_not_found";
  if (modelSelectionIsClosed(organisation.lifecycle))
    return "organisation_lifecycle_conflict";
  const stored = await storeKey();
  if (stored !== null || organisation.lifecycle !== "active") return stored;
  const route = await resolveOrganisationModelRouteForSelection({
    env,
    scope,
    now,
    selection,
  });
  return route.ok ? null : activationModelRouteError(route.error.code);
}

export async function selectOrganisationModel(
  input: ModelSelectionInput &
    Readonly<{
      expectedConfigurationVersion: number;
      selectedByUserId: UserId;
      key?: Readonly<{
        provider: ModelKeyProvider;
        apiKey: ModelApiKey<ModelKeyProvider>;
      }>;
    }>,
): Promise<
  Result<
    Readonly<{
      selection: OrganisationInferenceSelection;
      configurationVersion: number;
    }>,
    Readonly<{ code: ModelSelectionProblem }>
  >
> {
  const { env, scope, key, now } = input;
  const problem = await modelSelectionProblem(
    input,
    key === undefined
      ? undefined
      : async () => {
          const stored = await storeOrganisationModelCredential({
            db: scope.database,
            keys: env,
            organisationId: scope.organisationId,
            ...key,
            now,
          });
          return stored.ok
            ? null
            : `organisation_${key.provider}_api_key_store_failed`;
        },
  );
  return problem === null
    ? selectOrganisationInferenceSelection({
        db: scope.database,
        organisationId: scope.organisationId,
        selection: input.selection,
        expectedConfigurationVersion: input.expectedConfigurationVersion,
        selectedByUserId: input.selectedByUserId,
        now,
      })
    : { ok: false, error: { code: problem } };
}
