import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { META_SAVED_AT_CELL_KEY } from "@kiji-kinetics/costs-sheet-crdt";
import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import { assertNever } from "@kiji-kinetics/std";
import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";
import type { CatalogExecutionContext } from "@kiji-kinetics/agent-tools/catalog/execute";
import type {
  StaffPageChange,
  StaffPageToolReceipt,
} from "@kiji-kinetics/agent-tools/catalog/types";
import { StaffPageRequestError } from "@kiji-kinetics/agent-tools/errors";
import type {
  CostsGoogleSheetPullResult,
  CostsGoogleSheetPullTool,
  CostsGoogleSheetPushTool,
  CostsSheetEditRequest,
  CostsSheetEditResult,
  CostsSheetEditTool,
  MarketIndicatorsSearchTool,
} from "@kiji-kinetics/area-kitchen-contract/server/costs-tools";
import {
  collaborationEditDeadline,
  collaborationMember,
  liveDeviceMember,
  stepDone,
  stepRefused,
  storedAccessEnded,
  type StaffPageOutcome,
  type StoredAccessEnded,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { sessionTurnExecution } from "@kiji-kinetics/conversation/chat/turn-access";
import { queryJapanMarketIndicators } from "../../market-indicators/domain";
import type { MarketIndicatorStoreEnv } from "../../market-indicators/store";
import { CommerceReadRequestError } from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import type { Env } from "@kiji-kinetics/kernel/env";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { KitchenOrganisationActor } from "../../actors/organisation-kitchen-rpc";
import type { CostsSheetChangeOrigin } from "../../actors/costs-sheet-draft";
import {
  runCostsGoogleSheetAction,
  type CostsGoogleSheetAction,
  type CostsGoogleSheetSyncError,
  type CostsOverviewSource,
} from "../../costs-google-sheets/sync";
import type { OrganisationMember } from "@kiji-kinetics/tenancy/data/control-plane";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import { preflightHarnessTurnLease } from "@kiji-kinetics/agent/actors/agent-session-harness-authority";
import { resolveCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  requireSessionExecution,
  type SessionExecutionAdmission,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import type {
  CommerceToolReads,
  PreparedCommerceRead,
} from "@kiji-kinetics/area-commerce-contract/server/tool-reads";

const COSTS_SHEET_DRAFT_SCOPE = "costs-sheet:shop";
const COSTS_GOOGLE_SHEET_SCOPE = "costs-google-sheet:shop";

type SessionCostsStaffWork = Readonly<{
  merchantId: string;
  userId: UserId;
  personId: string;
  client: CommerceAdminClient;
}>;

/**
 * What the costs tools need from commerce for one turn. Commerce gives it,
 * and the Worker passes it, so Kitchen imports no file of commerce here.
 */
export type CostsCommerce = CommerceToolReads &
  Readonly<{
    /** Prepares one commerce read of this turn for the grant that is selected. */
    prepareRead(
      selectGrant: (
        input: Parameters<
          CommerceToolReads["selectMerchantReportSourceGrant"]
        >[3],
      ) => ReturnType<CommerceToolReads["selectMerchantReportSourceGrant"]>,
      label: string,
    ): Promise<PreparedCommerceRead>;
    /**
     * The Commerce clients of one person of the Organisation, behind this
     * turn's admission. Null when Commerce is not configured.
     */
    adminClient(actor: string): CommerceAdminClient | null;
    entityPlaneClient(actor: string): CommerceEntityPlaneClient | null;
  }>;

type SessionCostsHost = Readonly<{
  database: OrganisationDatabase;
  marketIndicatorEnv: MarketIndicatorStoreEnv;
  organisationId: string;
  commerce: CostsCommerce;
  /**
   * An agent change of the shared sheet: the content check of a draft that
   * every member reads, then `change` with the agent as its origin.
   */
  changeSheetDraft: <Result>(
    operationId: string,
    boundary: CatalogExecutionContext,
    change: (
      edit: Readonly<{
        member: OrganisationMember;
        deadlineAt: number;
        origin: CostsSheetChangeOrigin;
      }>,
    ) => Promise<Result>,
  ) => Promise<ToolEffect<Result>>;
  editSheetDraft: (
    request: CostsSheetEditRequest,
    edit: Readonly<{
      member: OrganisationMember;
      deadlineAt: number;
      origin: CostsSheetChangeOrigin;
    }>,
  ) => Promise<CostsSheetEditResult | StoredAccessEnded>;
  /** One Google Sheets action of KIT-04 for the person of this turn. */
  syncGoogleSheet: (
    action: CostsGoogleSheetAction,
    userId: UserId,
    overview: CostsOverviewSource,
  ) => ReturnType<typeof runCostsGoogleSheetAction>;
  /** Checks that the turn may read each record of the sheet. */
  prepareCostsReads: () => Promise<
    Readonly<{ merchantId: string; personId: string }>
  >;
  runStaffEffect: (
    effect: Readonly<{
      label: string;
      scope: string;
      draftName: string;
      operation: string;
      body: unknown;
      operationId: string;
      result: (changed: StaffPageChange) => string;
      run: (
        work: SessionCostsStaffWork,
        idempotencyKey: string,
      ) => Promise<StaffPageOutcome>;
    }>,
  ) => Promise<ToolEffect<StaffPageToolReceipt>>;
}>;

export function embeddedHarnessCostsTools(
  env: Env,
  storage: DurableObjectStorage,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
  commerce: CostsCommerce,
): Readonly<{
  searchMarketIndicators: MarketIndicatorsSearchTool;
  editCostsSheet: CostsSheetEditTool;
  pushCostsGoogleSheet: CostsGoogleSheetPushTool;
  pullCostsGoogleSheet: CostsGoogleSheetPullTool;
}> {
  const organisationId = execution.scope.organisationId;
  /** The agent of this turn as the shared sheet names it, for one operation. */
  const agentOrigin = async (...operation: readonly string[]) => ({
    kind: "session_turn" as const,
    execution: sessionTurnExecution(lease),
    agent: await resolveCollaborationAgent(execution.scope, assignment),
    operationId: JSON.stringify([
      lease.session.sessionId,
      lease.turn.turnId,
      ...operation,
    ]),
  });
  return createEmbeddedHarnessCostsTools({
    database: execution.scope.database,
    marketIndicatorEnv: env,
    organisationId: String(organisationId),
    commerce,
    changeSheetDraft: async (operationId, boundary, change) => {
      const deadlineAt = collaborationEditDeadline(
        storage,
        lease,
        boundary,
        Date.now(),
      );
      await requireSessionExecution(execution, lease);
      const member = await collaborationMember(
        execution.scope.database,
        organisationId,
        lease,
        "edit",
      );
      return {
        kind: "shared_draft",
        member,
        unavailable: "costs sheet information-flow authority unavailable",
        draft: {
          shared: "every_member",
          edit: {
            draft: "Costs sheet",
            capabilityId: CAPABILITY_KEYS.commerceSupplyCostSave,
            integrationAccountId: "platform",
            resourceScope: COSTS_SHEET_DRAFT_SCOPE,
          },
        },
        run: async () => {
          const active = preflightHarnessTurnLease(storage, lease, Date.now());
          if (!active.ok) {
            throw new Error(
              `Costs sheet edit authority expired: ${active.error.code}`,
            );
          }
          await requireSessionExecution(execution, lease);
          const changed = await change({
            member,
            deadlineAt,
            origin: await agentOrigin(operationId),
          });
          await requireSessionExecution(execution, lease);
          return changed;
        },
      };
    },
    editSheetDraft: async (request, edit) => {
      const organisation =
        await requireActiveOrganisationActorAtPlacement<KitchenOrganisationActor>(
          {
            env,
            organisationId,
            placement: execution.scope.placement,
            now: Date.now(),
          },
        );
      const result = await organisation.editCostsSheetDraft({
        organisationId,
        changes: request.changes,
        userId: edit.member.userId,
        deadlineAt: edit.deadlineAt,
        origin: edit.origin,
      });
      if (!result.ok) {
        if (result.error.code === "stored_access_ended")
          return storedAccessEnded("costs sheet");
        throw new Error(`Costs sheet edit failed: ${result.error.code}`);
      }
      return {
        documentId: "costs-sheet",
        revision: result.value.revision,
        generation: result.value.generation,
        cells: result.value.cells.filter(
          (cell) => cell.cellKey !== META_SAVED_AT_CELL_KEY,
        ),
      };
    },
    syncGoogleSheet: (action, userId, overview) =>
      runCostsGoogleSheetAction(
        {
          env,
          scope: execution.scope,
          userId,
          overview,
          nowMs: overview.nowMs,
        },
        action,
      ),
    prepareCostsReads: async () => {
      await requireSessionExecution(execution, lease);
      const member = await liveDeviceMember(
        execution.scope.database,
        organisationId,
        lease,
      );
      if (member === null) {
        throw new StaffPageRequestError(
          "Only a member of this workspace can read its costs and margins. Nothing was read. Tell the person.",
        );
      }
      const requiredReads = [
        "recipe_revision",
        "offer",
        "inventory_position",
      ] as const;
      const preparedReads: PreparedCommerceRead[] = [];
      const missingReads: (typeof requiredReads)[number][] = [];
      let firstDenied: CommerceReadRequestError | null = null;
      for (const read of requiredReads) {
        try {
          preparedReads.push(
            await commerce.prepareRead(
              commerce.selectMerchantReportSourceGrant.bind(
                null,
                lease,
                read,
                "internal",
              ),
              "costs",
            ),
          );
        } catch (error) {
          if (
            error instanceof CommerceReadRequestError &&
            error.failure.code === "commerce_context_authority_denied"
          ) {
            missingReads.push(read);
            firstDenied ??= error;
            continue;
          }
          throw error;
        }
      }
      if (firstDenied !== null) {
        throw new CommerceReadRequestError(firstDenied.failure, missingReads);
      }
      const primary = preparedReads[0];
      if (primary === undefined) {
        throw new Error("costs read unprepared");
      }
      return {
        merchantId: primary.merchantId,
        personId: String(member.personId),
      };
    },
    runStaffEffect: async (effect) => {
      const work = await commerce.prepareStaffPageWork(
        env,
        execution,
        lease,
        assignment,
        "recipe_revision",
        effect.label,
      );
      return {
        kind: "staff_page",
        work,
        unavailable: `${effect.label} information-flow authority unavailable`,
        effect: {
          sink: {
            kind: "tool_effect" as const,
            destinationAuthority: lease.requestAuthority,
            capabilityId: CAPABILITY_KEYS.commerceSupplyCostSave,
            integrationAccountId: "platform",
            resourceScope: effect.scope,
            approvalSatisfied: false,
          },
          route: `/v1/control/organisations/${organisationId}/commerce/costs`,
          operation: effect.operation,
          body: effect.body,
          operationId: effect.operationId,
          result: effect.result,
          run: (key) =>
            effect.run(
              {
                merchantId: work.context.merchantId,
                userId: work.member.userId,
                personId: String(work.member.personId),
                client: work.context.client,
              },
              key,
            ),
          // A push changes no record of the shop.
          settled: () => Promise.resolve(),
        },
        content: {
          member: work.member,
          edit: {
            draft: effect.draftName,
            capabilityId: CAPABILITY_KEYS.commerceSupplyCostSave,
            integrationAccountId: "platform",
            resourceScope: effect.scope,
          },
        },
      };
    },
  });
}

function createEmbeddedHarnessCostsTools(host: SessionCostsHost): Readonly<{
  searchMarketIndicators: MarketIndicatorsSearchTool;
  editCostsSheet: CostsSheetEditTool;
  pushCostsGoogleSheet: CostsGoogleSheetPushTool;
  pullCostsGoogleSheet: CostsGoogleSheetPullTool;
}> {
  return {
    searchMarketIndicators: (request) =>
      queryJapanMarketIndicators(host.marketIndicatorEnv, {
        query: request.query,
        category: request.category,
        compatibleBaseUnit: request.unit,
        nowMs: Date.now(),
      }),
    editCostsSheet: (request, operationId, boundary) =>
      host.changeSheetDraft(
        operationId,
        boundary,
        host.editSheetDraft.bind(null, request),
      ),
    pushCostsGoogleSheet: (operationId) =>
      pushGoogleSheetForSession(host, operationId),
    pullCostsGoogleSheet: (operationId, boundary) =>
      pullGoogleSheetForSession(host, operationId, boundary),
  };
}

/**
 * KIT-04: push the saved model to the linked Google Sheet, as the page's Push
 * to Sheet button does, with the page's receipt. A person links the Sheet.
 */
async function pushGoogleSheetForSession(
  host: SessionCostsHost,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  return host.runStaffEffect({
    label: "costs Google Sheet push",
    scope: COSTS_GOOGLE_SHEET_SCOPE,
    draftName: "Costs Google Sheet",
    operation: "costs.google_sheets_push",
    body: {},
    operationId,
    result: () =>
      "The saved Costs & margins model is in the linked Google Sheet. The draft, stock and live menu prices did not change. The Sheets button on the Costs & margins page opens the Sheet.",
    run: async (work) => {
      const entityPlaneClient = host.commerce.entityPlaneClient(work.personId);
      if (entityPlaneClient === null) {
        throw new Error("costs Google Sheet Commerce unavailable");
      }
      const pushed = await host.syncGoogleSheet(
        { kind: "google_sheets_push" },
        work.userId,
        {
          adminClient: work.client,
          entityPlaneClient,
          organisationId: host.organisationId,
          merchantId: work.merchantId,
          nowMs: Date.now(),
          db: host.database,
        },
      );
      if (!pushed.ok) return stepRefused(googleSheetRefusal(pushed.error));
      const { link, counts } = pushed.value;
      return stepDone({
        pushedAt: link?.lastPushedAt ?? null,
        ...counts,
      });
    },
  });
}

/**
 * KIT-04: pull the edited cells of the linked Google Sheet into the shared
 * draft, as the page's Pull to draft button does. The result holds counts
 * only: the cells reach the turn through costs_read.
 */
async function pullGoogleSheetForSession(
  host: SessionCostsHost,
  operationId: string,
  boundary: CatalogExecutionContext,
): Promise<ToolEffect<CostsGoogleSheetPullResult | StoredAccessEnded>> {
  const prepared = await host.prepareCostsReads();
  const adminClient = host.commerce.adminClient(prepared.personId);
  const entityPlaneClient = host.commerce.entityPlaneClient(prepared.personId);
  if (adminClient === null || entityPlaneClient === null) {
    throw new Error("costs Google Sheet Commerce unavailable");
  }
  return host.changeSheetDraft(operationId, boundary, async (edit) => {
    const pulled = await host.syncGoogleSheet(
      {
        kind: "google_sheets_pull",
        origin: edit.origin,
        deadlineAt: edit.deadlineAt,
      },
      edit.member.userId,
      {
        adminClient,
        entityPlaneClient,
        organisationId: host.organisationId,
        merchantId: prepared.merchantId,
        nowMs: Date.now(),
        db: host.database,
      },
    );
    if (!pulled.ok) {
      if (pulled.error.code === "costs_sheet_access_ended") {
        return storedAccessEnded("costs sheet");
      }
      throw new StaffPageRequestError(googleSheetRefusal(pulled.error));
    }
    const changedCount = pulled.value.changedCount ?? 0;
    const skippedCount = pulled.value.skippedCount ?? 0;
    return {
      changedCount,
      skippedCount,
      result:
        changedCount > 0
          ? "The pulled cells are in the shared draft. Call costs_read to see draftCells, and ask the person to check them and click Save changes."
          : "The Google Sheet matches the saved model. The draft did not change.",
    };
  });
}

/**
 * The words of a refused Sheets action for the agent. They name no text of
 * Google or of the Sheet: the Sheets popover shows the provider's reason.
 */
function googleSheetRefusal(error: CostsGoogleSheetSyncError): string {
  switch (error.code) {
    case "google_drive_not_connected":
      return "Google Drive is not connected, or its access ended. Nothing was sent. Tell the person to connect Google Drive in Settings › Integrations.";
    case "google_sheets_not_linked":
    case "google_sheets_invalid_spreadsheet":
      return "No Google Sheet is linked to Costs & margins. Nothing was sent. Only a person links a Sheet, with the Sheets button on the Costs & margins page: tell the person.";
    case "google_sheets_api_failed":
      return "Google Sheets refused the request. The Sheets button on the Costs & margins page shows the reason. Tell the person, and do not try again now.";
    case "commerce_unavailable":
    case "commerce_scope_mismatch":
    case "costs_sheet_unavailable":
    case "costs_sheet_access_ended":
      return "Costs & margins is unavailable now. Nothing changed. Try again in a moment.";
    default:
      return assertNever(error.code);
  }
}
