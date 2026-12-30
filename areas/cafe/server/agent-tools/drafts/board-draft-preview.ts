import type { CollaborationAgent } from "@kiji-kinetics/collaboration";
import { resolveCanvasCollaborationAgent } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import type { HarnessToolArgumentObserver } from "@kiji-kinetics/agent/actors/embedded-harness";
import type { MenuBoardDraftEdit } from "../../actors/menu-board-agent-action";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { OrganisationMenuBoardPreviewRpc } from "../../actors/menu-boards";
import { readSessionTurnFlowBinding } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import { sessionTurnExecution } from "@kiji-kinetics/conversation/chat/turn-access";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { traceLog, traceWarn } from "@kiji-kinetics/kernel/observability";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  collaborationEditDeadline,
  collaborationMember,
  passSharedDraftExit,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { harnessCapabilitiesFromCapabilityKeys } from "@kiji-kinetics/agent-tools/catalog/code-mode";
import { requireLiveMenuDraftAuthority } from "./handlers";
import { draftBoardId, draftChange } from "./board-draft-edit";

const FRAME_INTERVAL_MS = 100;
const SETTLE_LIMIT_MS = 1_500;

type DraftCall = {
  readonly previewId: string;
  boardId: string | null;
  latest: MenuBoardDraftEdit | null;
  checked: Promise<PreviewAuthority | null> | null;
  authority: PreviewAuthority | null;
  sent: string | null;
  sentAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  chain: Promise<void>;
};

type PreviewAuthority = Readonly<{
  agent: CollaborationAgent;
  userId: import("@kiji-kinetics/control-api/ids").UserId;
}>;

export function createMenuBoardDraftPreview(
  context: SessionToolContext,
): HarnessToolArgumentObserver {
  const calls = new Map<string, DraftCall>();
  const startedAt = Date.now();

  const send = (call: DraftCall, draft: MenuBoardDraftEdit | null): void => {
    call.chain = call.chain.then(async () => {
      const authority = call.authority;
      if (authority === null || call.boardId === null) return;
      const key = JSON.stringify(draft);
      if (key === call.sent) return;
      call.sent = key;
      call.sentAt = Date.now();
      try {
        const organisation = await requireActiveOrganisationActorAtPlacement<
          PlacedActorRpc & OrganisationMenuBoardPreviewRpc
        >({
          env: context.env,
          organisationId: context.execution.scope.organisationId,
          placement: context.execution.scope.placement,
          now: Date.now(),
        });
        const result = await organisation.previewMenuBoardEdit({
          agent: authority.agent,
          execution: sessionTurnExecution(context.lease),
          organisationId: context.execution.scope.organisationId,
          boardId: call.boardId,
          previewId: call.previewId,
          draft,
          userId: authority.userId,
          deadlineAt: collaborationEditDeadline(
            context.storage,
            context.lease,
            { kind: "direct" },
            startedAt,
          ),
        });
        if (!result.ok) call.authority = null;
      } catch (error) {
        call.authority = null;
        traceWarn("menu_board.draft_preview_failed", {
          requestId: newRequestId(),
          session_id: String(context.lease.session.sessionId),
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });
  };

  const schedule = (call: DraftCall, now: boolean): void => {
    if (call.authority === null) return;
    if (now) {
      if (call.timer !== null) clearTimeout(call.timer);
      call.timer = null;
      send(call, call.latest);
      return;
    }
    if (call.timer !== null) return;
    call.timer = setTimeout(
      () => {
        call.timer = null;
        send(call, call.latest);
      },
      Math.max(0, FRAME_INTERVAL_MS - (Date.now() - call.sentAt)),
    );
  };

  return {
    observe(input) {
      if (input.name !== "menu_board_edit") return;
      const change = draftChange(input.arguments);
      const boardId = draftBoardId(input.arguments, input.complete);
      if (change === null || boardId === null) return;
      const { draft } = change;
      const key = `${input.callId}:${String(change.index)}`;
      let call = calls.get(key);
      if (call === undefined) {
        call = {
          previewId: `draft:${input.callId.slice(0, 190)}:${String(change.index)}`,
          boardId,
          latest: null,
          checked: null,
          authority: null,
          sent: null,
          sentAt: 0,
          timer: null,
          chain: Promise.resolve(),
        };
        calls.set(key, call);
      }
      if (call.boardId !== boardId) return;
      call.latest = draft;
      if (call.checked === null) {
        const pending = call;
        pending.checked = previewAuthority(context, boardId);
        pending.chain = pending.chain.then(async () => {
          pending.authority = (await pending.checked) ?? null;
        });
        pending.chain.then(
          () => schedule(pending, input.complete),
          () => undefined,
        );
        return;
      }
      schedule(call, input.complete);
    },
    abandon() {
      for (const call of calls.values()) {
        if (call.timer !== null) clearTimeout(call.timer);
        call.timer = null;
        if (call.sent !== null) send(call, null);
      }
      calls.clear();
    },
    async settle() {
      const waits = [...calls.values()].map((call) => {
        if (call.timer !== null) schedule(call, true);
        return call.chain;
      });
      calls.clear();
      if (waits.length === 0) return;
      await Promise.race([
        Promise.all(waits),
        new Promise((resolve) => setTimeout(resolve, SETTLE_LIMIT_MS)),
      ]);
    },
  };
}

async function previewAuthority(
  context: SessionToolContext,
  boardId: string,
): Promise<PreviewAuthority | null> {
  const { env, storage, execution, lease, assignment } = context;
  try {
    const capabilities = harnessCapabilitiesFromCapabilityKeys(
      assignment.authorityPartition.capabilityKeys,
    );
    if (
      !capabilities.ok ||
      !capabilities.value.some(
        (capability) => capability === CAPABILITY_KEYS.commerceMenuDraftEdit,
      )
    )
      throw new Error("The turn has no menu draft edit capability");
    await requireLiveMenuDraftAuthority(execution, storage, lease);
    const organisationId = execution.scope.organisationId;
    const member = await collaborationMember(
      execution.scope.database,
      organisationId,
      lease,
      "edit",
    );
    const current = await readSessionTurnFlowBinding(storage.sql, {
      organisationId,
      sessionId: lease.session.sessionId,
      turnId: lease.turn.turnId,
    });
    if (
      !current.ok ||
      current.value === null ||
      current.value.authorityPartitionDigest !== lease.authorityPartitionDigest
    )
      throw new Error("The turn's flow binding is unavailable");
    await passSharedDraftExit(
      env,
      execution,
      lease,
      member,
      {
        draft: "Menu board",
        capabilityId: CAPABILITY_KEYS.commerceMenuDraftEdit,
        integrationAccountId: "platform",
        resourceScope: `menu-board:${boardId}`,
      },
      current.value.binding.flowLabel,
      [],
      "check",
    );
    return {
      agent: await resolveCanvasCollaborationAgent(execution.scope, assignment),
      userId: member.userId,
    };
  } catch (error) {
    traceLog("menu_board.draft_preview_refused", {
      requestId: newRequestId(),
      session_id: String(lease.session.sessionId),
      reason: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
