import type {
  AuthorizedCustomConnectorSetupCommit,
  CustomConnectorDefinitionV1,
  CustomConnectorSetupAttempt,
} from "@kiji-kinetics/area-integrations/server/custom-connectors/index";
import type { VaultHandle } from "@kiji-kinetics/authority/credential-vault/index";
import type { VariantBy } from "@kiji-kinetics/type-utils";

declare const attempt: VariantBy<
  CustomConnectorSetupAttempt,
  "lifecycle",
  "verified"
>;
declare const definition: CustomConnectorDefinitionV1;
declare const candidateCredentialRef: VaultHandle;

const forgedAuthorization = {
  attempt,
  definition,
  candidateCredentialRef,
};

// @ts-expect-error Setup commit authority is issued only after current-state checks.
const invalidAuthorization: AuthorizedCustomConnectorSetupCommit =
  forgedAuthorization;

void invalidAuthorization;
