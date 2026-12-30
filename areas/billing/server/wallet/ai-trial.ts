import type { UserId } from "@kiji-kinetics/control-api";
import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

export async function claimAiTrial(
  db: GlobalDatabase,
  input: Readonly<{
    userId: UserId;
    organisationId: OrganisationId;
    now: number;
  }>,
): Promise<boolean> {
  const session = db.withSession("first-primary");
  await session
    .prepare(
      `INSERT INTO kiji_ai_trial (user_id, organisation_id, given_at)
       VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING`,
    )
    .bind(input.userId, input.organisationId, input.now)
    .run();
  const row = await session
    .prepare("SELECT organisation_id FROM kiji_ai_trial WHERE user_id = ?")
    .bind(input.userId)
    .first<{ organisation_id: unknown }>();
  return row?.organisation_id === input.organisationId;
}
