/**
 * The purge catalogue of the Worker (Refactor 17): the purge entries of each
 * table owner, joined in the order of `order`. The lifecycle port gives it
 * to tenancy (`organisation-lifecycle-parts.ts`), and `pnpm
 * lint:purge-catalogue` reads it. It holds the entries of the Worker's own
 * tables too.
 */
import { ACTOR_RUNTIME_PURGE_ENTRIES } from "@kiji-kinetics/actor-runtime/data/purge-entries";
import { AGENT_PURGE_ENTRIES } from "@kiji-kinetics/agent/data/purge-entries";
import { BILLING_PURGE_ENTRIES } from "@kiji-kinetics/area-billing/server/purge-entries";
import { BOOKS_PURGE_ENTRIES } from "@kiji-kinetics/area-books/server/data/purge-entries";
import { CAFE_PURGE_ENTRIES } from "@kiji-kinetics/area-cafe/server/data/purge-entries";
import { COMMERCE_PURGE_ENTRIES } from "@kiji-kinetics/area-commerce/server/data/purge-entries";
import { DEVICES_PURGE_ENTRIES } from "@kiji-kinetics/area-devices/server/purge-entries";
import { INBOX_PURGE_ENTRIES } from "@kiji-kinetics/area-inbox/server/data/purge-entries";
import { INTEGRATIONS_PURGE_ENTRIES } from "@kiji-kinetics/area-integrations/server/data/purge-entries";
import { KITCHEN_PURGE_ENTRIES } from "@kiji-kinetics/area-kitchen/server/data/purge-entries";
import { ORGANISATION_PURGE_ENTRIES } from "@kiji-kinetics/area-organisation/server/data/purge-entries";
import { AUTHORITY_PURGE_ENTRIES } from "@kiji-kinetics/authority/data/purge-entries";
import { CONNECTIONS_PURGE_ENTRIES } from "@kiji-kinetics/connections/data/purge-entries";
import { CONVERSATION_PURGE_ENTRIES } from "@kiji-kinetics/conversation/data/purge-entries";
import { OPERATIONS_PURGE_ENTRIES } from "@kiji-kinetics/operations/purge-entries";
import { OUTSIDE_APPS_PURGE_ENTRIES } from "@kiji-kinetics/surface-outside-apps/server/purge-entries";
import { SLACK_PURGE_ENTRIES } from "@kiji-kinetics/surface-slack/server/data/purge-entries";
import { VOICE_PURGE_ENTRIES } from "@kiji-kinetics/surface-voice/server/purge-entries";
import {
  joinPurgeCatalogue,
  TENANCY_PURGE_ENTRIES,
  type PurgeCatalogueEntry,
} from "@kiji-kinetics/tenancy/data/purge-catalogue";

/** The entries of the tables of the Worker. */
const WORKER_PURGE_ENTRIES = [
  {
    order: 900,
    table: "thread_binding",
    action: "erase",
    statement: "DELETE FROM thread_binding",
  },
  {
    order: 920,
    table: "tool_call",
    action: "erase",
    statement: "DELETE FROM tool_call",
  },
] as const satisfies readonly PurgeCatalogueEntry[];

export const PURGE_CATALOGUE = joinPurgeCatalogue(
  TENANCY_PURGE_ENTRIES,
  ACTOR_RUNTIME_PURGE_ENTRIES,
  CONNECTIONS_PURGE_ENTRIES,
  AUTHORITY_PURGE_ENTRIES,
  OPERATIONS_PURGE_ENTRIES,
  AGENT_PURGE_ENTRIES,
  CONVERSATION_PURGE_ENTRIES,
  BILLING_PURGE_ENTRIES,
  BOOKS_PURGE_ENTRIES,
  CAFE_PURGE_ENTRIES,
  COMMERCE_PURGE_ENTRIES,
  DEVICES_PURGE_ENTRIES,
  INBOX_PURGE_ENTRIES,
  INTEGRATIONS_PURGE_ENTRIES,
  KITCHEN_PURGE_ENTRIES,
  ORGANISATION_PURGE_ENTRIES,
  OUTSIDE_APPS_PURGE_ENTRIES,
  SLACK_PURGE_ENTRIES,
  VOICE_PURGE_ENTRIES,
  WORKER_PURGE_ENTRIES,
);
