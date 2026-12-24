import { createMailEvaluationSchema } from "@kiji-kinetics/area-inbox/server/mail-inbox/evaluation";
import { createActionLedgerSchema } from "@kiji-kinetics/authority/actors/action-ledger";
import { createCueDeliverySchema } from "@kiji-kinetics/agent/actors/cue-delivery";
import { createCommerceCueSchema } from "@kiji-kinetics/area-commerce/server/actors/commerce-cues";
import { createBakeCounterMemorySchema } from "@kiji-kinetics/area-kitchen/server/bakes/counter-memory";
import { schemaTransaction } from "@kiji-kinetics/actor-runtime/actors/schema-migrations";
import { createCaseContextDiscoveryEvaluationSchema } from "@kiji-kinetics/agent/case-context-discovery/evaluation-store";
import { createEvalSchema } from "@kiji-kinetics/area-brain/server/evals/store";
import { createMemorySchema } from "@kiji-kinetics/area-brain/server/memory/store";
import { createCaseContextCollectionEvidenceSchema } from "@kiji-kinetics/agent/case-context-discovery/evidence";
import { createTypeSafeConnectionSchema } from "@kiji-kinetics/agent/typesafe/connection";
import { createJevScreenRelevanceSchema } from "@kiji-kinetics/area-integrations/server/jev-features/screen-relevance";
import { createJevUsageRecordSchema } from "@kiji-kinetics/area-integrations/server/jev-features/usage-records";
import { createAiUseSchema } from "@kiji-kinetics/area-billing/server/meter/ai-use-store";
import { createAiWalletSchema } from "@kiji-kinetics/area-billing/server/wallet/wallet-store";
import { createJevPaidUseSchema } from "@kiji-kinetics/area-integrations/server/jev-features/paid-use";
import { createCaseContextCollectionRelationshipSchema } from "@kiji-kinetics/agent/case-context-discovery/relationships";

export function createOrganisationSchema(storage: DurableObjectStorage): void {
  const sql = storage.sql;
  sql.exec(`CREATE TABLE IF NOT EXISTS state_object_policy_export_barrier (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1)
  )`);
  const transaction = schemaTransaction(storage, sql);
  sql.exec(
    `CREATE TABLE IF NOT EXISTS organisation_meta (
      organisation_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      plan TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
  );
  sql.exec(
    `CREATE TABLE IF NOT EXISTS organisation_policy_head (
      organisation_id TEXT PRIMARY KEY,
      active_version INTEGER NOT NULL,
      restriction_version INTEGER NOT NULL,
      digest TEXT NOT NULL,
      body TEXT NOT NULL,
      activated_at INTEGER NOT NULL
    )`,
  );
  createActionLedgerSchema(sql);
  createCueDeliverySchema(sql, transaction);
  transaction(createCaseContextDiscoveryEvaluationSchema.bind(null, sql));
  transaction(createTypeSafeConnectionSchema.bind(null, sql));
  transaction(createJevScreenRelevanceSchema.bind(null, sql));
  transaction(createJevUsageRecordSchema.bind(null, sql));
  transaction(createJevPaidUseSchema.bind(null, sql));
  transaction(createAiUseSchema.bind(null, sql));
  transaction(createAiWalletSchema.bind(null, sql));
  transaction(createMailEvaluationSchema.bind(null, sql));
  transaction(createCaseContextCollectionRelationshipSchema.bind(null, sql));
  transaction(createCaseContextCollectionEvidenceSchema.bind(null, sql));
  transaction(createMemorySchema.bind(null, sql));
  transaction(createEvalSchema.bind(null, sql));
  // Kitchen's memory first: it keeps the counter pieces of the read copy that
  // the commerce schema drops (Refactor 19 step 5).
  transaction(createBakeCounterMemorySchema.bind(null, sql));
  createCommerceCueSchema(sql, transaction);
}
