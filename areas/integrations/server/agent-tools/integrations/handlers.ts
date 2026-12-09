import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { HarnessTurnLease } from "@kiji-kinetics/contracts";
import { parseCaseId } from "@kiji-kinetics/kernel/ids";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { HarnessIntegrationListRequest } from "./services";
import {
  readIntegrationDiscovery,
  type IntegrationDiscoveryObservation,
} from "@kiji-kinetics/authority/access-control/integration-discovery";
import { admitSessionInformationFlowObservation } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";

export async function listIntegrationsForEmbeddedHarness(
  context: SessionToolContext,
  request: HarnessIntegrationListRequest,
): Promise<import("@kiji-kinetics/contracts").IntegrationDiscoveryView> {
  const { storage, execution, lease, assignment } = context;
  const organisationId = execution.scope.organisationId;
  await requireSessionExecution(execution, lease);
  if (request.kind !== "list") {
    throw new Error("integration discovery request invalid");
  }
  if (assignment.sessionId !== lease.session.sessionId) {
    throw new Error("integration discovery authority unavailable");
  }
  const caseId = parseCaseId(assignment.caseId);
  if (!caseId.ok) {
    throw new Error("integration discovery Case identity unavailable");
  }
  const discovered = await readIntegrationDiscovery({
    db: execution.scope.database,
    accountAccess: execution.scope.accountAccess,
    userAuthority: acceptedExecutionAuthority(
      lease.session.sessionId,
      lease.turn.turnId,
    ),
    organisationId,
    requestAuthority: lease.requestAuthority,
    authorityPartition: assignment.authorityPartition,
    caseId: caseId.value,
    observedAt: Date.now(),
    observe: commitIntegrationDiscoveryObservation.bind(
      null,
      storage,
      execution,
      lease,
    ),
  });
  if (!discovered.ok) {
    throw new Error(
      `integration discovery unavailable: ${discovered.error.stage}`,
    );
  }
  await requireSessionExecution(execution, lease);
  return discovered.value;
}

async function commitIntegrationDiscoveryObservation(
  storage: DurableObjectStorage,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  observation: IntegrationDiscoveryObservation,
): Promise<void> {
  const organisationId = execution.scope.organisationId;
  await requireSessionExecution(execution, lease);
  const admitted = await admitSessionInformationFlowObservation({
    authorizeCommit: requireSessionExecution.bind(null, execution, lease),
    sql: storage.sql,
    transactionSync: storage.transactionSync.bind(storage),
    organisationId,
    sessionId: lease.session.sessionId,
    turnId: lease.turn.turnId,
    authorityPartitionDigest: lease.authorityPartitionDigest,
    inputLabel: observation.inputLabel,
    observation: observation.evidence,
    observedAt: observation.evidence.observedAt,
  });
  if (!admitted.ok) {
    throw new Error(
      `integration discovery information-flow commit failed: ${admitted.error.code}`,
    );
  }
}
