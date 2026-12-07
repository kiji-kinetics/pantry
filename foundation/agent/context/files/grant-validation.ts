import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { fetchWithOrganisationPlacement } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { FileResourceAccessGrantTarget } from "@kiji-kinetics/authority/authorization/access-grants/types";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { readGoogleDriveFileMetadata } from "../../provider-adapters/google-drive";
import {
  resolveFileProviderAccess,
  storeFilePlacementCredential,
} from "../../provider-workflows/file-context-credential";
import type { Result } from "@kiji-kinetics/kernel/result";

import type { FileGrantValidationError } from "@kiji-kinetics/authority/authorization/access-grants/file-grant-parts";
export type { FileGrantValidationError } from "@kiji-kinetics/authority/authorization/access-grants/file-grant-parts";

export async function validateFileGrantTarget(
  input: Readonly<{
    readonly env: Env;
    readonly scope: OrganisationExecutionScope;
    readonly target: FileResourceAccessGrantTarget;
    readonly now: number;
  }>,
): Promise<Result<FileResourceAccessGrantTarget, FileGrantValidationError>> {
  const fetcher = fetchWithOrganisationPlacement.bind(
    null,
    input.scope,
    runtimeFetch,
  );
  const integrationAccountId = parseIntegrationAccountId(
    input.target.integrationAccountId,
  );
  if (!integrationAccountId.ok) return identityMismatch();
  const access = await resolveFileProviderAccess({
    env: input.env,
    db: input.scope.database,
    storeCredential: storeFilePlacementCredential.bind(
      null,
      input.env,
      input.scope,
    ),
    organisationId: input.scope.organisationId,
    integrationAccountId: integrationAccountId.value,
    provider: "google_drive",
    fetcher,
    now: input.now,
  });
  if (!access.ok) return inaccessible();
  const metadata = await readGoogleDriveFileMetadata({
    accessToken: access.value.accessToken,
    providerFileId: input.target.scope.providerFileId,
    fetcher,
  });
  if (
    !metadata.ok ||
    metadata.value.trashed ||
    metadata.value.providerFileId !== input.target.scope.providerFileId
  ) {
    return inaccessible();
  }
  return {
    ok: true,
    value: {
      ...input.target,
      scope: {
        kind: "gdrive_file",
        providerFileId: metadata.value.providerFileId,
        name: metadata.value.name,
      },
    },
  };
}

function inaccessible(): Result<never, FileGrantValidationError> {
  return { ok: false, error: { code: "provider_resource_not_accessible" } };
}

function identityMismatch(): Result<never, FileGrantValidationError> {
  return { ok: false, error: { code: "provider_resource_identity_mismatch" } };
}
