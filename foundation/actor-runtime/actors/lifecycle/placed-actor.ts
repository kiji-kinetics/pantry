import { DurableObject } from "cloudflare:workers";
import { errorMessage } from "@kiji-kinetics/std";

import type { Env } from "@kiji-kinetics/kernel/env";
import { startIsolateLocationRead } from "@kiji-kinetics/kernel/isolate-location";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  activateActor,
  admitActorActivation,
  createActorActivationSchema,
} from "../actor-activation";
import { createActorExecutionBarrierSchema } from "../actor-execution-quiescence";
import {
  createActorImportSchema,
  exportActorPlacement,
  importActorPlacement,
  type ActorExportError,
  type ActorExportRef,
  type ActorExportRequest,
  type ActorImportedState,
  type ActorImportRequest,
  type ActorImportSqlMigration,
} from "../actor-export";
import type {
  ActorActivationRequest,
  ActorActivationResult,
  ActorFenceToken,
} from "../actor-registry";
import {
  eraseInactiveActorState,
  inspectActorRelocationReadiness,
  type ActorRelocationReadiness,
  type InactiveActorErasureRequest,
} from "../actor-relocation-state";
import { eraseUnregisteredActorState } from "../unregistered-actor-erasure";

interface PlacedActorOptions {
  readonly executionBarrier: boolean;
}

export interface PlacedActorExportSource {
  readonly referencedR2Keys: readonly string[];
}

const NO_ARCHIVE_KEYS: Result<readonly string[], ActorExportError> = {
  ok: true,
  value: [],
};

export abstract class PlacedActor<
  Quiesced = unknown,
> extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env, options: PlacedActorOptions) {
    super(ctx, env);
    startIsolateLocationRead(env, ctx);
    createActorActivationSchema(ctx.storage.sql);
    createActorImportSchema(ctx.storage.sql);
    if (options.executionBarrier)
      createActorExecutionBarrierSchema(ctx.storage.sql);
  }

  protected abstract acceptsActivation(input: ActorActivationRequest): boolean;

  protected abstract quiesceForExport(
    expectedFenceToken: ActorFenceToken,
  ): Promise<Result<Quiesced, ActorExportError>>;

  protected async referencedArchiveKeys(): Promise<
    Result<Iterable<string>, ActorExportError>
  > {
    return NO_ARCHIVE_KEYS;
  }

  protected async prepareExport(
    _quiesced: Quiesced,
  ): Promise<Result<PlacedActorExportSource, ActorExportError>> {
    const keys = await this.referencedArchiveKeys();
    if (!keys.ok) return keys;
    return { ok: true, value: { referencedR2Keys: [...keys.value] } };
  }

  protected importSqlMigration(): ActorImportSqlMigration | undefined {
    return undefined;
  }

  protected async prepareErasure(): Promise<() => Promise<void>> {
    return async () => {};
  }

  async activate(
    input: ActorActivationRequest,
  ): Promise<ActorActivationResult> {
    if (!(await admitActorActivation(this.env, input)))
      return { ok: false, error: { code: "activation_placement_conflict" } };
    if (!this.acceptsActivation(input))
      return { ok: false, error: { code: "activation_conflict" } };
    return this.ctx.storage.transactionSync(
      activateActor.bind(null, this.ctx.storage.sql, input),
    );
  }

  async inspectRelocationReadiness(request: {
    readonly expectedFenceToken: ActorFenceToken;
    readonly stage: "preflight" | "quiescent";
  }): Promise<Result<ActorRelocationReadiness, ActorExportError>> {
    const ready = inspectActorRelocationReadiness(this.ctx.storage, request);
    if (!ready.ok || ready.value.kind === "blocked") return ready;
    try {
      const keys = await this.referencedArchiveKeys();
      if (!keys.ok) return keys;
      for (const key of new Set(keys.value)) {
        if ((await this.env.ARCHIVE.head(key)) === null)
          return { ok: false, error: { code: "referenced_r2_missing", key } };
      }
      return ready;
    } catch (error) {
      return {
        ok: false,
        error: { code: "export_read_failed", detail: errorMessage(error) },
      };
    }
  }

  async exportPlacementState(
    input: ActorExportRequest,
  ): Promise<Result<ActorExportRef, ActorExportError>> {
    const quiesced = await this.quiesceForExport(input.expectedFenceToken);
    if (!quiesced.ok) return quiesced;
    const source = await this.prepareExport(quiesced.value);
    if (!source.ok) return source;
    return exportActorPlacement({
      storage: this.ctx.storage,
      bucket: this.env.ARCHIVE,
      root: this.env.DATA_ENCRYPTION_ROOT,
      request: input,
      referencedR2Keys: source.value.referencedR2Keys,
    });
  }

  async importPlacementState(
    input: ActorImportRequest,
  ): Promise<Result<ActorImportedState, ActorExportError>> {
    const sqlMigration = this.importSqlMigration();
    return importActorPlacement({
      storage: this.ctx.storage,
      bucket: this.env.ARCHIVE,
      root: this.env.DATA_ENCRYPTION_ROOT,
      request: input,
      ...(sqlMigration === undefined ? {} : { sqlMigration }),
    });
  }

  async eraseUnregisteredState() {
    const after = await this.prepareErasure();
    const erased = await eraseUnregisteredActorState(
      this.env,
      this.ctx.storage,
    );
    if (erased.ok) await after();
    return erased;
  }

  async eraseInactivePlacementState(request: InactiveActorErasureRequest) {
    const after = await this.prepareErasure();
    const erased = await eraseInactiveActorState(
      this.env,
      this.ctx.storage,
      request,
    );
    if (erased.ok) await after();
    return erased;
  }
}
