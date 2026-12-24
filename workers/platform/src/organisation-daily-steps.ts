import type { OrganisationDailyStep } from "@kiji-kinetics/conversation/messages/attachment-collection";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { deleteEndedBakerySurfaceEffects } from "@kiji-kinetics/area-kitchen/server/data/bakery-surface-retention";
import { deleteOldActivity } from "@kiji-kinetics/operations/activity";
import { deleteOldDecisions } from "@kiji-kinetics/operations/decisions";
import { deleteOldEventWatches } from "@kiji-kinetics/operations/event-watch";
import { deleteExpiredChats } from "@kiji-kinetics/conversation/chat/expiry";
import { moveIdleChatsCold } from "@kiji-kinetics/conversation/chat/cold-chats";
import { deleteIdleConnections } from "@kiji-kinetics/surface-outside-apps/server/store";

/**
 * The daily work of each Organisation that runs in its daily pass, after the
 * attachment collection: the retention of the page effects, of the
 * relevance records, of the activity with its decisions and its watches
 * (FND-12) and of the Portal chats, the move of idle chats to cold storage
 * (Plan 112), and the end of the outside apps that nobody uses (MCP-01).
 */
export const ORGANISATION_DAILY_STEPS: readonly OrganisationDailyStep[] = [
  async function deletePageEffects(_env, scope, now) {
    await deleteEndedBakerySurfaceEffects({
      db: scope.database,
      organisationId: scope.organisationId,
      now,
    });
  },
  async function deleteRelevanceRecords(env, scope, now) {
    const organisation = await requireActiveOrganisationActorAtPlacement({
      env,
      organisationId: scope.organisationId,
      placement: scope.placement,
      now,
    });
    await organisation.deleteOldScreenRelevanceRecords({
      organisationId: scope.organisationId,
      now,
    });
  },
  async function deleteOldOperations(_env, scope, now) {
    const old = {
      db: scope.database,
      organisationId: scope.organisationId,
      now,
    };
    await deleteOldDecisions(old);
    await deleteOldActivity(old);
    await deleteOldEventWatches(old);
  },
  async function deleteOldChats(env, scope, now) {
    await deleteExpiredChats(env, scope, now);
  },
  async function moveOldChatsCold(env, scope, now) {
    await moveIdleChatsCold(env, scope, now);
  },
  async function endIdleOutsideApps(_env, scope, now) {
    await deleteIdleConnections(scope, now);
  },
];
