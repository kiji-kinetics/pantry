import type { ConnectorIdentity } from "@kiji-kinetics/contracts";
import type { RequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { CountRow } from "@kiji-kinetics/actor-runtime/actors/sql-rows";
import { scheduleCaseWorkAlarm } from "./alarm";
import type { ChannelAlarmDue } from "./channel-adapter";
export { invalid } from "./ingress-content";

export async function scheduleAcceptedCaseWorkAlarm(
  storage: DurableObjectStorage,
  channels: readonly ChannelAlarmDue[],
  requestId: RequestId,
): Promise<void> {
  const scheduled = await scheduleCaseWorkAlarm(storage, channels, requestId);
  if (scheduled.ok) return;
  traceWarn("connector.case_work_alarm_deferred", {
    requestId,
    reason: scheduled.error.code,
  });
}

export type ConnectorAdmission = (
  identity: ConnectorIdentity,
) => Promise<OrganisationExecutionScope | null>;

export const CASE_WORK_CONCURRENCY = 4;

export function count(
  sql: SqlStorage,
  table: "connector_ingress" | "connector_delivery",
): number {
  return (
    sql.exec<CountRow>(`SELECT COUNT(*) AS count FROM ${table}`).toArray()[0]
      ?.count ?? 0
  );
}
