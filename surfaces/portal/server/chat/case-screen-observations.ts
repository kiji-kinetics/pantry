import type { CaseScreenObservationView } from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { VISIBLE_CONVERSATIONS_SQL } from "@kiji-kinetics/conversation/chat/conversation-access";
import { parseConversation } from "@kiji-kinetics/conversation/chat/conversation";
import type { ConversationScope } from "@kiji-kinetics/conversation/chat/store";

const MAX_OBSERVATIONS = 200;

export async function readCaseScreenObservations(
  db: OrganisationDatabase,
  scope: ConversationScope,
  caseId: string,
): Promise<readonly CaseScreenObservationView[]> {
  const rows = await db
    .prepare(
      `${VISIBLE_CONVERSATIONS_SQL} SELECT state_json FROM visible_conversation WHERE case_id = ?`,
    )
    .bind(scope.organisationId, scope.userId, caseId)
    .all<{ state_json: unknown }>();
  const observations: CaseScreenObservationView[] = [];
  for (const row of rows.results) {
    if (typeof row.state_json !== "string") continue;
    const conversation = parseConversation(JSON.parse(row.state_json));
    for (const event of conversation.timeline) {
      if (event.kind !== "user") continue;
      for (const part of event.parts) {
        if (part.kind !== "surface_observation") continue;
        const observation = part.observation;
        observations.push({
          page: observation.title,
          area: observation.area,
          record: observation.record?.label ?? null,
          capturedAt: observation.capturedAt,
          sentAt: event.createdAt,
          sources: observation.sources,
        });
      }
    }
  }
  return observations
    .sort((left, right) => right.sentAt - left.sentAt)
    .slice(0, MAX_OBSERVATIONS);
}
