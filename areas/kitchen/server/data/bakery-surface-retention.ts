import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

const ENDED_SURFACE_EFFECT_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
const ENDED_SURFACE_EFFECT_PAGE = 500;

const ENDED_EFFECTS = `SELECT effect.effect_id FROM bakery_surface_effect_delivery AS effect
  WHERE effect.organisation_id = ?1 AND effect.updated_at < ?2
    AND (effect.state_kind <> 'dispatching' OR effect.deadline_at < ?2)
    AND NOT EXISTS (SELECT 1 FROM bakery_agent_run_save AS saved
                     WHERE saved.effect_id = effect.effect_id)
    AND NOT EXISTS (SELECT 1 FROM bakery_agent_scenario_save AS saved
                     WHERE saved.effect_id = effect.effect_id)
  ORDER BY effect.updated_at, effect.effect_id LIMIT ?3`;

export async function deleteEndedBakerySurfaceEffects(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    now: number;
  }>,
): Promise<void> {
  const bindings = [
    input.organisationId,
    input.now - ENDED_SURFACE_EFFECT_RETENTION_MS,
    ENDED_SURFACE_EFFECT_PAGE,
  ];
  await input.db.batch([
    input.db
      .prepare(
        `DELETE FROM bakery_surface_timeline_event
          WHERE organisation_id = ?1 AND effect_id IN (${ENDED_EFFECTS})`,
      )
      .bind(...bindings),
    input.db
      .prepare(
        `DELETE FROM bakery_surface_effect_delivery
          WHERE effect_id IN (${ENDED_EFFECTS})`,
      )
      .bind(...bindings),
  ]);
}
