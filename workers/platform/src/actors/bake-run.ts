import { DurableObject } from "cloudflare:workers";
import type { CobotRunSignal } from "@kiji-kinetics/control-api";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { BakeRunRecord } from "@kiji-kinetics/kitchen-control-api";

import type { CobotRunRpc } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { BakePlanActor } from "./bake-plan";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { BakeRunAction } from "@kiji-kinetics/area-kitchen/server/bakes/commands";
import {
  bakeRunPauseCount,
  pauseBakeRun,
  readBakeRunRecord,
  receiveBakeRunSignal,
  resumeBakeRun,
  settleBakeRun,
  startBakeRun,
  stopBakeRun,
  watchBakeRun,
  type BakeRunContext,
  type BakeRunError,
  type BakeRunPauseCount,
  type BakeRunStart,
  type RunActor,
} from "@kiji-kinetics/area-kitchen/server/bakes/run";
import {
  loadBakeRun,
  runBakeRunSchemaMigrations,
} from "@kiji-kinetics/area-kitchen/server/bakes/run-store";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  bakeRunDevicePorts,
  bakeRunNotices,
  type BakeRunRpc,
} from "@kiji-kinetics/area-kitchen/server/bakes/run-ports";

const bakeText = BAKE_TEXTS.text;

export class BakeRunActor
  extends DurableObject<Env>
  implements BakeRunRpc, CobotRunRpc
{
  #queue: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    runBakeRunSchemaMigrations(ctx.storage);
  }

  #serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(operation, operation);
    this.#queue = next.catch(() => undefined);
    return next;
  }

  async #context(organisationIdRaw: string): Promise<BakeRunContext | null> {
    const parsed = parseOrganisationId(organisationIdRaw);
    if (!parsed.ok) return null;
    const organisationId = parsed.value as OrganisationId;
    const resolved = await OrganisationExecutionScope.resolve(
      this.env,
      organisationId,
    );
    if (!resolved.ok) return null;
    const scope = resolved.value;
    const storage = this.ctx.storage;
    return {
      sql: storage.sql,
      db: scope.database,
      organisationId,
      actorId: this.ctx.id.toString(),
      devices: bakeRunDevicePorts(this.env, scope),
      notices: bakeRunNotices(this.env, scope),
      endProposal: async (reason) => {
        const run = loadBakeRun(storage.sql);
        if (run === null) return;
        const organisation = await requireActiveOrganisationActorAtScope({
          env: this.env,
          scope,
          now: Date.now(),
        });
        await organisation.runBakeCommand({
          organisationId,
          command: { kind: "end", proposalId: run.proposalId, reason },
        });
      },
      alarm: {
        at: (time) => storage.setAlarm(time),
        clear: () => storage.deleteAlarm(),
      },
    };
  }

  async #stored(): Promise<BakeRunContext | null> {
    const run = loadBakeRun(this.ctx.storage.sql);
    return run === null ? null : this.#context(run.organisationId);
  }

  start(
    input: Readonly<{ organisationId: string; start: BakeRunStart }>,
  ): Promise<Result<null, BakeRunError>> {
    return this.#serial(async () => {
      const ctx = await this.#context(input.organisationId);
      if (ctx === null)
        return {
          ok: false,
          error: {
            code: "bake_run_missing",
            message: bakeText("The Organisation is not active."),
          },
        };
      const started = await startBakeRun(ctx, input.start, Date.now());
      return started.ok ? { ok: true, value: null } : started;
    });
  }

  receiveCobotSignal(signal: CobotRunSignal): Promise<void> {
    return this.#serial(async () => {
      const ctx = await this.#stored();
      if (ctx !== null) await receiveBakeRunSignal(ctx, signal, Date.now());
    });
  }

  control(
    input: Readonly<{ action: BakeRunAction; actor: RunActor }>,
  ): Promise<Result<BakeRunPauseCount, BakeRunError>> {
    return this.#serial(async () => {
      const ctx = await this.#stored();
      if (ctx === null)
        return {
          ok: false,
          error: {
            code: "bake_run_missing",
            message: bakeText("This bake run has not started."),
          },
        };
      const now = Date.now();
      const { action, actor } = input;
      const done =
        action.kind === "pause"
          ? await pauseBakeRun(ctx, actor, now)
          : action.kind === "resume"
            ? await resumeBakeRun(ctx, actor, now)
            : action.kind === "settle"
              ? await settleBakeRun(ctx, action, actor, now)
              : await stopBakeRun(ctx, actor, now);
      return done.ok
        ? { ok: true, value: bakeRunPauseCount(done.value) }
        : done;
    });
  }

  read(): Promise<Omit<BakeRunRecord, "check" | "problem"> | null> {
    return this.#serial(async () => {
      const ctx = await this.#stored();
      return ctx === null ? null : readBakeRunRecord(ctx);
    });
  }

  erase(): Promise<void> {
    return this.#serial(async () => {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
    });
  }

  override async alarm(): Promise<void> {
    await this.#serial(async () => {
      const ctx = await this.#stored();
      if (ctx === null) await this.ctx.storage.deleteAlarm();
      else await watchBakeRun(ctx, Date.now());
    });
  }
}

declare module "@kiji-kinetics/kernel/env" {
  interface Env {
    BAKE_RUN?: DurableObjectNamespace<BakeRunActor>;
    BAKE_PLAN?: DurableObjectNamespace<BakePlanActor>;
  }
}
