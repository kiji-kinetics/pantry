import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { modelProviderFetch } from "../../model-exit/provider-fetch";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceLog } from "@kiji-kinetics/kernel/observability";
import {
  isOrganisationPolicyPlacementActive,
  parseOrganisationPolicySnapshot,
} from "@kiji-kinetics/authority/policy-snapshot";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  publishCaseContextDiscoveryPolicy,
  repinCaseContextDiscoveryPolicy,
  readCaseContextDiscoveryPolicy,
} from "../../case-context-discovery/evaluation-store";
import {
  readTypeSafeConnection,
  mutateTypeSafeConnection,
} from "../../typesafe/connection";
import {
  currentTypeSafeAuthority,
  moveMailSwitch,
  resolvePantryTypeSafeKey,
  resolveTypeSafeCredential,
  sameTypeSafeAuthority,
  type TypeSafeAuthority,
} from "../../typesafe/authority";
import { evaluateOperationalCaseContextDiscovery } from "../../case-context-discovery/operational-evaluation";
import {
  caseContextDiscoveryReadiness,
  caseContextDiscoveryRouteAuthority,
  parseCaseContextDiscoveryPolicy,
  identifier,
  integerIn,
} from "../../case-context-discovery/policy";
import { digestCanonical } from "@kiji-kinetics/authority/policy/information-flow/digest";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import type {
  OrganisationActivatePolicyInput,
  OrganisationPolicyActivation,
  OrganisationPolicyActivationError,
  OrganisationPolicyHead,
  OrganisationPolicyHeadRow,
} from "@kiji-kinetics/authority/actors/organisation/policy-types";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { FlowLabel } from "@kiji-kinetics/authority/policy/information-flow/index";
import type {
  OperationalCaseContextDiscoveryRequest,
  OperationalCaseContextDiscoverySourceRequest,
} from "../../case-context-discovery/operational-evaluation";
import type { SchemaTransaction } from "@kiji-kinetics/actor-runtime/actors/schema-migrations";
import {
  organisationPlacementConflict,
  readOrganisationMetaRow,
  validateActionOrganisation,
} from "@kiji-kinetics/tenancy/actors/organisation/organisation-record";
import type { OrganisationStateError } from "@kiji-kinetics/tenancy/actors/organisation/types";

export type PolicyJevPort = Readonly<{
  repinMailClassification(
    input: Readonly<{
      db: OrganisationExecutionScope["database"];
      organisationId: OrganisationId;
      from: TypeSafeAuthority;
      to: TypeSafeAuthority;
      now: number;
    }>,
  ): Promise<unknown>;
}>;

export type PolicyCaseContextSourcePort = Readonly<{
  unsupportedReplySource(source: Readonly<{ source: string }>): boolean;
  sourceAccess(
    scope: OrganisationExecutionScope,
    sql: SqlStorage,
    accountId: string,
  ): Promise<
    Result<
      Readonly<{ authority: RequestAuthority; label: FlowLabel }>,
      Readonly<{
        code:
          | "case_context_collection_relationship_invalid"
          | "case_context_collection_relationship_unavailable"
          | "organisation_placement_conflict";
      }>
    >
  >;
  parseSourceRequest(
    raw: unknown,
  ): OperationalCaseContextDiscoverySourceRequest | null;
  verifiedRequest(
    input: Readonly<{
      scope: OrganisationExecutionScope;
      sql: SqlStorage;
      request: OperationalCaseContextDiscoverySourceRequest;
    }>,
  ): Promise<
    Result<
      OperationalCaseContextDiscoveryRequest,
      Readonly<{
        code:
          | "case_context_collection_relationship_invalid"
          | "case_context_collection_relationship_unavailable"
          | "case_context_collection_relationship_conflict"
          | "organisation_placement_conflict";
      }>
    >
  >;
}>;

export type OrganisationPolicyHost = Readonly<{
  env: Env;
  storage: DurableObjectStorage;
  rearm(): Promise<unknown>;
  transaction(): SchemaTransaction;
  jev: PolicyJevPort;
  caseContextSource: PolicyCaseContextSourcePort;
}>;

export interface OrganisationPolicyRpc {
  readCaseContextDiscoveryConfiguration(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<unknown>;
  readTypeSafeConnectionConfiguration(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<unknown>;
  manageTypeSafeConnection(
    input: Readonly<{
      organisationId: OrganisationId;
      actorId: string;
      body: unknown;
    }>,
  ): Promise<unknown>;
  readCaseContextDiscoverySourceReadiness(
    input: Readonly<{
      organisationId: OrganisationId;
      source: "gmail" | "whatsapp" | "commerce";
      integrationAccountId: string;
    }>,
  ): Promise<unknown>;
  publishCaseContextDiscoveryConfiguration(
    input: Readonly<{
      organisationId: OrganisationId;
      actorId: string;
      body: unknown;
    }>,
  ): Promise<unknown>;
  evaluateCaseContextDiscovery(
    input: Readonly<{
      organisationId: OrganisationId;
      request: unknown;
    }>,
  ): Promise<unknown>;
  activatePolicy(
    input: OrganisationActivatePolicyInput,
  ): Promise<
    Result<OrganisationPolicyActivation, OrganisationPolicyActivationError>
  >;
}

export async function admittedReadCaseContextDiscoveryConfiguration(
  host: OrganisationPolicyHost,
  scope: OrganisationExecutionScope,
) {
  const organisation = validateActionOrganisation(
    host.storage.sql,
    scope.organisationId,
  );
  if (!organisation.ok) return organisation;
  const head = readCaseContextDiscoveryPolicy(
    host.storage.sql,
    scope.organisationId,
  );
  return {
    ok: true as const,
    value: {
      revision: head.revision,
      policy: head.policy,
      rollout: "operational_shadow_and_admin_metadata_review" as const,
    },
  };
}

export async function admittedReadTypeSafeConnectionConfiguration(
  host: OrganisationPolicyHost,
  scope: OrganisationExecutionScope,
) {
  const organisation = validateActionOrganisation(
    host.storage.sql,
    scope.organisationId,
  );
  if (!organisation.ok) return organisation;
  const credential = await resolveTypeSafeCredential({
    sql: host.storage.sql,
    db: scope.database,
    keys: host.env,
    organisationId: scope.organisationId,
  });
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return organisationPlacementConflict();
  const connection = readTypeSafeConnection(
    host.storage.sql,
    scope.organisationId,
  );
  const authority = currentTypeSafeAuthority(
    host.storage.sql,
    scope.organisationId,
  );
  const resolved =
    credential !== null &&
    sameTypeSafeAuthority(credential.authority, authority);
  return {
    ok: true as const,
    value: {
      connection,
      credentialConfigured:
        connection.kind === "connected" &&
        resolved &&
        authority.kind === "organisation_byo",
      authority: resolved ? authority : null,
    },
  };
}

export async function admittedManageTypeSafeConnection(
  host: OrganisationPolicyHost,
  input: Readonly<{
    organisationId: OrganisationId;
    actorId: string;
    body: unknown;
  }>,
  scope: OrganisationExecutionScope,
) {
  const organisation = validateActionOrganisation(
    host.storage.sql,
    scope.organisationId,
  );
  if (!organisation.ok) return organisation;
  const before = currentTypeSafeAuthority(
    host.storage.sql,
    scope.organisationId,
  );
  try {
    return await mutateTypeSafeConnection({
      sql: host.storage.sql,
      transaction: host.transaction(),
      keys: host.env,
      scope,
      actorId: input.actorId,
      body: input.body,
      fetcher: runtimeFetch,
      now: Date.now,
    });
  } finally {
    const head = readCaseContextDiscoveryPolicy(
      host.storage.sql,
      scope.organisationId,
    );
    const authority = currentTypeSafeAuthority(
      host.storage.sql,
      scope.organisationId,
    );
    if (
      head.policy.mode !== "disabled" &&
      !sameTypeSafeAuthority(
        authority,
        caseContextDiscoveryRouteAuthority(head.policy.route),
      )
    ) {
      host.storage.transactionSync(
        repinCaseContextDiscoveryPolicy.bind(
          null,
          host.storage.sql,
          scope.organisationId,
          head.revision,
          authority,
          Date.now(),
        ),
      );
    }
    await moveMailSwitch({
      sql: host.storage.sql,
      transaction: host.storage.transactionSync.bind(host.storage),
      db: scope.database,
      organisationId: scope.organisationId,
      previous: before,
      repin: host.jev.repinMailClassification,
      now: Date.now(),
    });
    await host.rearm();
  }
}

export async function admittedReadCaseContextDiscoverySourceReadiness(
  host: OrganisationPolicyHost,
  input: Readonly<{
    organisationId: OrganisationId;
    source: "gmail" | "whatsapp" | "commerce";
    integrationAccountId: string;
  }>,
  scope: OrganisationExecutionScope,
) {
  const organisation = validateActionOrganisation(
    host.storage.sql,
    scope.organisationId,
  );
  if (!organisation.ok) return organisation;
  const credential = await resolveTypeSafeCredential({
    sql: host.storage.sql,
    db: scope.database,
    keys: host.env,
    organisationId: scope.organisationId,
  });
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return organisationPlacementConflict();
  const readiness = caseContextDiscoveryReadiness({
    policy: readCaseContextDiscoveryPolicy(
      host.storage.sql,
      scope.organisationId,
    ).policy,
    credential,
    source: input.source,
    integrationAccountId: input.integrationAccountId,
  });
  return {
    ok: true as const,
    value: readiness,
  };
}

export async function admittedPublishCaseContextDiscoveryConfiguration(
  host: OrganisationPolicyHost,
  input: Readonly<{
    organisationId: OrganisationId;
    actorId: string;
    body: unknown;
  }>,
  scope: OrganisationExecutionScope,
) {
  const organisation = validateActionOrganisation(
    host.storage.sql,
    scope.organisationId,
  );
  if (!organisation.ok) return organisation;
  const body = input.body;
  if (
    !isRecord(body) ||
    Object.keys(body).length !== 3 ||
    !identifier(body.commandId) ||
    !integerIn(body.expectedRevision, 0, Number.MAX_SAFE_INTEGER - 1)
  ) {
    return {
      ok: false as const,
      error: { code: "case_context_discovery_policy_invalid" as const },
    };
  }
  const policy = parseCaseContextDiscoveryPolicy(body.policy);
  if (!policy.ok) return policy;
  if (
    policy.value.mode === "party_context" &&
    policy.value.sources.some(host.caseContextSource.unsupportedReplySource)
  ) {
    return {
      ok: false as const,
      error: {
        code: "case_context_discovery_activation_unavailable" as const,
      },
    };
  }
  const requestDigest = await digestCanonical({
    actorId: input.actorId,
    expectedRevision: body.expectedRevision,
    policy: policy.value,
  });
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return organisationPlacementConflict();
  if (policy.value.mode !== "disabled") {
    const authority = currentTypeSafeAuthority(
      host.storage.sql,
      scope.organisationId,
    );
    if (
      !sameTypeSafeAuthority(
        authority,
        caseContextDiscoveryRouteAuthority(policy.value.route),
      ) ||
      (authority.kind === "pantry_platform" &&
        resolvePantryTypeSafeKey(host.env) === null)
    ) {
      return {
        ok: false as const,
        error: {
          code: "case_context_discovery_activation_unavailable" as const,
        },
      };
    }
    if (policy.value.mode === "party_context") {
      for (const source of policy.value.sources) {
        const access = await host.caseContextSource.sourceAccess(
          scope,
          host.storage.sql,
          source.integrationAccountId,
        );
        if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
          return organisationPlacementConflict();
        if (!access.ok)
          return {
            ok: false as const,
            error: {
              code: "case_context_discovery_activation_unavailable" as const,
            },
          };
      }
    }
  }
  const result = publishCaseContextDiscoveryPolicy({
    sql: host.storage.sql,
    transaction: host.transaction(),
    organisationId: scope.organisationId,
    commandId: body.commandId,
    requestDigest,
    expectedRevision: body.expectedRevision,
    policy: policy.value,
    actorId: input.actorId,
    now: Date.now(),
  });
  await host.rearm();
  return result;
}

export async function admittedEvaluateCaseContextDiscovery(
  host: OrganisationPolicyHost,
  input: Readonly<{ organisationId: OrganisationId; request: unknown }>,
  scope: OrganisationExecutionScope,
) {
  const organisation = validateActionOrganisation(
    host.storage.sql,
    scope.organisationId,
  );
  if (!organisation.ok) return organisation;
  const request = host.caseContextSource.parseSourceRequest(input.request);
  if (request === null) {
    return {
      ok: false as const,
      error: { code: "case_context_discovery_evaluation_invalid" as const },
    };
  }
  const scoped = await host.caseContextSource.verifiedRequest({
    scope,
    sql: host.storage.sql,
    request,
  });
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return {
      ok: false as const,
      error: { code: "organisation_placement_conflict" as const },
    };
  if (!scoped.ok) return scoped;
  const sourceAccess = await host.caseContextSource.sourceAccess(
    scope,
    host.storage.sql,
    scoped.value.anchor.selection.integrationAccountId,
  );
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return {
      ok: false as const,
      error: { code: "organisation_placement_conflict" as const },
    };
  if (!sourceAccess.ok) return sourceAccess;
  const credential = await resolveTypeSafeCredential({
    sql: host.storage.sql,
    db: scope.database,
    keys: host.env,
    organisationId: scope.organisationId,
  });
  if (!(await isOrganisationExecutionActive(host.storage.sql, scope)))
    return {
      ok: false as const,
      error: { code: "organisation_placement_conflict" as const },
    };
  const result = await evaluateOperationalCaseContextDiscovery({
    sql: host.storage.sql,
    transaction: host.transaction(),
    credential,
    scope,
    request: scoped.value,
    sourceAccess: sourceAccess.value,
    signal: new AbortController().signal,
    fetcher:
      credential?.backend === "google_vertex" ||
      credential?.backend === "google_gemini"
        ? modelProviderFetch(host.env)
        : runtimeFetch,
    now: Date.now,
  });
  await host.rearm();
  return result;
}

export async function activateOrganisationPolicy(
  host: OrganisationPolicyHost,
  input: OrganisationActivatePolicyInput,
): Promise<
  Result<OrganisationPolicyActivation, OrganisationPolicyActivationError>
> {
  const organisation = readOrganisationMetaRow(host.storage.sql);

  if (organisation === undefined) {
    return { ok: false, error: { code: "organisation_not_initialized" } };
  }

  if (organisation.organisation_id !== input.organisationId) {
    return { ok: false, error: { code: "organisation_mismatch" } };
  }

  const parsed = parseOrganisationPolicySnapshot(input.snapshot);

  if (!parsed.ok) {
    return { ok: false, error: { code: "invalid_policy_snapshot" } };
  }

  const body = JSON.stringify(parsed.value);
  const digest = await sha256Hex(body);
  if (
    !(await isOrganisationPolicyPlacementActive(
      host.env.DB,
      input.organisationId,
      input.placement,
    ))
  ) {
    return { ok: false, error: { code: "policy_placement_conflict" } };
  }
  const localPlacement = host.storage.sql
    .exec(
      `SELECT 1 FROM state_object_activation WHERE singleton = 1 AND organisation_id = ?
     AND placement_epoch = ? AND placement_cell_id = ?
     AND NOT EXISTS (SELECT 1 FROM state_object_policy_export_barrier)`,
      input.organisationId,
      input.placement.placement.placementEpoch,
      input.placement.placement.placementCellId,
    )
    .toArray()[0];
  if (localPlacement === undefined) {
    return { ok: false, error: { code: "policy_placement_conflict" } };
  }
  const current = readOrganisationPolicyHead(host.storage.sql);

  if (current !== undefined && parsed.value.version < current.active_version) {
    return {
      ok: false,
      error: {
        code: "policy_version_stale",
        activeVersion: current.active_version,
        receivedVersion: parsed.value.version,
      },
    };
  }

  if (
    current !== undefined &&
    parsed.value.version === current.active_version
  ) {
    return current.digest === digest
      ? existingPolicyActivation(host.storage.sql, current)
      : {
          ok: false,
          error: {
            code: "policy_version_conflict",
            version: parsed.value.version,
          },
        };
  }

  host.storage.sql.exec(
    `INSERT INTO organisation_policy_head (
       organisation_id, active_version, restriction_version, digest, body, activated_at
     )
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (organisation_id) DO UPDATE SET
       active_version = excluded.active_version,
       restriction_version = excluded.restriction_version,
       digest = excluded.digest,
       body = excluded.body,
       activated_at = excluded.activated_at`,
    input.organisationId,
    parsed.value.version,
    parsed.value.version,
    digest,
    body,
    input.activatedAt,
  );
  const head: OrganisationPolicyHead = {
    activeVersion: parsed.value.version,
    restrictionVersion: parsed.value.version,
    digest,
    activatedAt: input.activatedAt,
  };
  traceLog("organisation.policy_activated", {
    requestId: input.requestId,
    organisation_id: input.organisationId,
    active_version: head.activeVersion,
    restriction_version: head.restrictionVersion,
    consumers: 0,
    delivered: 0,
    pending: 0,
  });
  return {
    ok: true,
    value: { head, consumers: 0, delivered: 0, pending: 0 },
  };
}

function readOrganisationPolicyHead(
  sql: SqlStorage,
): OrganisationPolicyHeadRow | undefined {
  return sql
    .exec<OrganisationPolicyHeadRow>(
      `SELECT organisation_id, active_version, restriction_version, digest, body, activated_at
       FROM organisation_policy_head
       LIMIT 1`,
    )
    .toArray()[0];
}

function policyHeadFromRow(
  row: OrganisationPolicyHeadRow,
): OrganisationPolicyHead {
  return {
    activeVersion: row.active_version,
    restrictionVersion: row.restriction_version,
    digest: row.digest,
    activatedAt: row.activated_at,
  };
}

function existingPolicyActivation(
  _sql: SqlStorage,
  row: OrganisationPolicyHeadRow,
): Result<OrganisationPolicyActivation, OrganisationStateError> {
  return {
    ok: true,
    value: {
      head: policyHeadFromRow(row),
      consumers: 0,
      delivered: 0,
      pending: 0,
    },
  };
}
