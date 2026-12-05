import { DurableObject } from "cloudflare:workers";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { readShopHoursAt } from "@kiji-kinetics/tenancy/data/shop-hours";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { nextCardTime, runDeadlineCards } from "../bakes/deadline-card";
import { listBakeStockLevels } from "../bakes/records";

const ORGANISATION_KEY = "organisationId";

/**
 * The deadline card of the bake plan (Plan 106 D11): one Actor for each
 * Organisation, with one alarm at the next card time. It stores only the
 * Organisation id. A save of a level with a deadline, or a read of the bake
 * plan, arms it; each run arms the next card. Without a deadline, shop hours
 * or a sale in the last 7 days it deletes its alarm, and it writes nothing
 * more. Idle cost: one alarm a day for a shop that uses deadlines, none for
 * any other.
 *
 * @public The Worker runtime starts it by its class name (`BakePlanActor` in
 * workers/platform/wrangler.jsonc), through the export of integration-gateway.ts.
 */
export class BakePlanActor extends DurableObject<Env> {
  /** Sets the alarm at the next card time; writes only when it changes. */
  async arm(input: Readonly<{ organisationId: string }>): Promise<void> {
    const organisationId = parseOrganisationId(input.organisationId);
    if (!organisationId.ok) return;
    const stored = await this.ctx.storage.get<string>(ORGANISATION_KEY);
    if (stored !== input.organisationId)
      await this.ctx.storage.put(ORGANISATION_KEY, input.organisationId);
    const scope = await this.#scope(organisationId.value as OrganisationId);
    if (scope === null) return;
    const now = Date.now();
    const [hours, levels] = await Promise.all([
      readShopHoursAt(scope.database, scope.organisationId, now),
      listBakeStockLevels(scope.database, scope.organisationId, now),
    ]);
    const minutes = levels.flatMap((level) =>
      level.decideByMinute === null ? [] : [level.decideByMinute],
    );
    await this.#setAlarm(
      hours === null || minutes.length === 0
        ? null
        : nextCardTime(hours, minutes, now),
    );
  }

  override async alarm(): Promise<void> {
    const raw = await this.ctx.storage.get<string>(ORGANISATION_KEY);
    const organisationId = parseOrganisationId(raw ?? "");
    const scope = organisationId.ok
      ? await this.#scope(organisationId.value as OrganisationId)
      : null;
    if (scope === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    let next: number | null = null;
    try {
      next = await runDeadlineCards(this.env, scope, Date.now());
    } catch (error) {
      traceWarn("kitchen.bake_plan_deadline_failed", {
        requestId: newRequestId(),
        organisationId: scope.organisationId,
        error: error instanceof Error ? error.message : String(error),
      });
      // The alarm stops; the next save of a level or read of the plan arms
      // it again, so a lasting fault cannot run the alarm without end.
      next = null;
    }
    await this.#setAlarm(next);
  }

  async #setAlarm(at: number | null): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (at === null) {
      if (current !== null) await this.ctx.storage.deleteAlarm();
      return;
    }
    if (current !== at) await this.ctx.storage.setAlarm(at);
  }

  async #scope(
    organisationId: OrganisationId,
  ): Promise<OrganisationExecutionScope | null> {
    const scope = await OrganisationExecutionScope.resolve(
      this.env,
      organisationId,
    );
    return scope.ok ? scope.value : null;
  }
}

declare module "@kiji-kinetics/kernel/env" {
  interface Env {
    BAKE_PLAN?: DurableObjectNamespace<BakePlanActor>;
  }
}
