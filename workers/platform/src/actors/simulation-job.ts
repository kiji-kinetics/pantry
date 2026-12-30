import { DurableObject } from "cloudflare:workers";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { SimulationJobRpc } from "@kiji-kinetics/area-kitchen/server/simulation/job-commands";
import {
  cancelSimulationJob,
  runSimulationJobStep,
  type SimulationJobMemory,
} from "@kiji-kinetics/area-kitchen/server/simulation/job-runner";
import { wakeWatches } from "@kiji-kinetics/operations/event-watch";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

const JOB_KEY = "job";
const FAULTS_KEY = "faults";
const FAULT_RETRY_MS = 5_000;
const MAX_FAULTS = 30;

export class SimulationJobActor
  extends DurableObject<Env>
  implements SimulationJobRpc
{
  async start(
    input: Readonly<{ organisationId: string; jobId: string }>,
  ): Promise<void> {
    if ((await this.ctx.storage.get(JOB_KEY)) !== undefined) return;
    const memory: SimulationJobMemory = {
      organisationId: input.organisationId,
      jobId: input.jobId,
      snapshot: null,
      usedWallMs: 0,
      storedSummaries: 0,
    };
    await this.ctx.storage.put(JOB_KEY, memory);
    await this.ctx.storage.setAlarm(Date.now());
  }

  async cancel(): Promise<boolean> {
    const memory = await this.ctx.storage.get<SimulationJobMemory>(JOB_KEY);
    const scope = memory === undefined ? null : await this.#scope(memory);
    if (memory === undefined || scope === null) return false;
    return cancelSimulationJob({ env: this.env, scope, memory }, Date.now());
  }

  override async alarm(): Promise<void> {
    const storage = this.ctx.storage;
    const memory = await storage.get<SimulationJobMemory>(JOB_KEY);
    const scope = memory === undefined ? null : await this.#scope(memory);
    if (memory === undefined || scope === null) return this.#end();
    try {
      const step = await runSimulationJobStep(
        {
          env: this.env,
          scope,
          memory,
          remember: (next) => storage.put(JOB_KEY, next),
        },
        Date.now,
      );
      if (step.kind === "done") {
        await wakeWatches(this.env, scope, [
          {
            kind: "physics_job.ended",
            eventId: `ended:${memory.jobId}`,
            subjectId: memory.jobId,
            at: Date.now(),
          },
        ]);
        return await this.#end();
      }
      if ((await storage.get(FAULTS_KEY)) !== undefined)
        await storage.delete(FAULTS_KEY);
      await storage.setAlarm(step.at);
    } catch (error) {
      const faults = ((await storage.get<number>(FAULTS_KEY)) ?? 0) + 1;
      traceWarn("kitchen.simulation_job_step_failed", {
        requestId: newRequestId(),
        organisationId: scope.organisationId,
        jobId: memory.jobId,
        faults,
        error: error instanceof Error ? error.message : String(error),
      });
      if (faults >= MAX_FAULTS) return this.#end();
      await storage.put(FAULTS_KEY, faults);
      await storage.setAlarm(Date.now() + FAULT_RETRY_MS);
    }
  }

  async #end(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async #scope(
    memory: SimulationJobMemory,
  ): Promise<OrganisationExecutionScope | null> {
    const organisationId = parseOrganisationId(memory.organisationId);
    if (!organisationId.ok) return null;
    const scope = await OrganisationExecutionScope.resolve(
      this.env,
      organisationId.value as OrganisationId,
    );
    return scope.ok ? scope.value : null;
  }
}
