import type { RunState } from "@kiji-kinetics/production-simulation";
import { extractNativeOperationSummaries } from "@kiji-kinetics/production-simulation/recorded-execution";
import { isRecord } from "@kiji-kinetics/std";
import type { SimulatorConnection } from "../workflow-simulator/simulator-state";
import type { ExecutionWorker } from "./execution-client";

const uploadedByWorker = new WeakSet<ExecutionWorker>();

export async function uploadRunPhysicsSummaries(
  worker: ExecutionWorker,
  connection: SimulatorConnection,
): Promise<void> {
  if (connection.kind !== "workspace" || !connection.canManage) return;
  if (uploadedByWorker.has(worker)) return;
  uploadedByWorker.add(worker);
  try {
    const reply = await worker.request({ kind: "state" });
    if (!isRecord(reply) || reply.kind !== "state" || !isRecord(reply.run)) {
      return;
    }
    const summaries = await extractNativeOperationSummaries(
      reply.run as unknown as RunState,
    );
    if (summaries.length === 0) return;
    await connection.mutate(
      `/v1/control/organisations/${encodeURIComponent(connection.organisationId)}/bakery/physics-summaries`,
      { summaries },
      "Record physics summaries",
    );
  } catch {}
}
