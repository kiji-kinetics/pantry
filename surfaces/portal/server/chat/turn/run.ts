import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import {
  listOrganisationMembers,
  readActiveOrganisationMembershipRevision,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { readPendingSessionPermissionRequest } from "@kiji-kinetics/authority/data/agent-permission-request";
import { decideChatFlowSink } from "@kiji-kinetics/conversation/chat/information-flow";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { chatUserMessage } from "@kiji-kinetics/conversation/chat/attachments";
import { screenObservationReachesModel } from "../screen-observation-admission";
import {
  checkConversationDisclosure,
  conversationAudienceGate,
} from "@kiji-kinetics/conversation/chat/conversation-disclosure";
import { memoryService } from "@kiji-kinetics/area-brain-contract/server/memory/memory-service";
import { listProjectMembers } from "@kiji-kinetics/conversation/projects/access";
import { bindConversationTurnAccess } from "@kiji-kinetics/conversation/chat/turn-access";
import { authorizeConversation } from "@kiji-kinetics/conversation/chat/conversation-access";
import type {
  ChatPermissionRequest,
  ChatReceiptReference,
} from "@kiji-kinetics/control-api";
import { bindCompletedChatHistory } from "@kiji-kinetics/conversation/chat/forks";
import { currentProjectSnapshot } from "@kiji-kinetics/conversation/chat/project-context-binding";
import { FlowBinding } from "@kiji-kinetics/authority/policy/information-flow/index";
import type { Env } from "@kiji-kinetics/kernel/env";
import { readOrganisationCodexConnection } from "@kiji-kinetics/agent/models/codex-connection";
import {
  deriveDirectCaseIdentities,
  deriveConversationTurnStream,
  processConversationCaseCommand,
  type ConversationCaseActor,
} from "@kiji-kinetics/conversation/actors/case-direct-processing";
import {
  parseRequestId,
  type ControlSessionId,
  type RequestId,
} from "@kiji-kinetics/kernel/ids";
import { traceLog } from "@kiji-kinetics/kernel/observability";
import {
  ConversationGenerationFailure,
  conversationCommandFailure,
  failureNamesItsCause,
  supersededAuthorityFailure,
  traceConversationFailure,
  unfinishedResponseFailure,
} from "../generation-failure";
import { buildControlAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type { OrganisationModelRoute } from "@kiji-kinetics/agent/models/route";
import { createWorkerMessageLinkEgress } from "@kiji-kinetics/agent/messages/link-egress";
import { readChatDocumentation } from "../documentation";
import {
  conversationTimeline,
  timelineVisibleMessages,
  normalizeConversationTimeline,
  type Conversation,
  type ConversationDocument,
} from "@kiji-kinetics/conversation/chat/conversation";
import type { ChatDocumentRead } from "@kiji-kinetics/conversation/chat/input-admission";
import { buildAssistantTimelineEvent } from "@kiji-kinetics/conversation/chat/timeline";
import {
  readConversation,
  saveConversation,
  type ConversationScope,
} from "@kiji-kinetics/conversation/chat/store";
import {
  conversationPrompt,
  promptDocuments,
  workspaceCanvasPrompt,
} from "../prompt";
import { organisationServices } from "@kiji-kinetics/area-organisation-contract/server/organisation-services";
import type { Language } from "@kiji-kinetics/std/language";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  type ConversationExecutionFailure,
  type RunningConversation,
  authorizeConversationExecution,
  nextRunningWork,
} from "../application";
import { timelineEventCancelsRequest } from "./admission";
import {
  appendConfirmedSourceContexts,
  currentUserBrowserContext,
  currentUserMessage,
  currentUserSurfaceContext,
  documentHasUrl,
  sharedMemberUserId,
} from "./context";
import { interruptConversation, settleConversationFailure } from "./failure";
import { turnChatEffort } from "@kiji-kinetics/conversation/chat/turn/model";
import {
  ACTIVITY_PROMPT_LINES,
  activityReaderKey,
  listActivity,
} from "@kiji-kinetics/operations/activity";
import {
  agentChatPermission,
  chatFlowDenialMessage,
  chatPermissionRequest,
  settleConversationPermission,
} from "./permission";
import { requestWasSteered } from "./steering";
import {
  addConversationModelUsage,
  appendBakerySurfaceTimelineEvents,
  appendMessageTimelineEvents,
  appendModelUsageToLatestAssistant,
  appendToolSettledTimelineEvent,
  appendToolStartedTimelineEvent,
  chatActionFlowSink,
  completedChatAction,
  documentationTool,
  emptyConversationModelUsage,
  nextTimelineSequence,
  writtenDocumentationAction,
} from "./timeline";

// A sentence of the chat that has its Japanese in `CHAT_TEXTS` (Plan 101).
const chatText = CHAT_TEXTS.text;

/**
 * The step was denied only because a workspace capability is off. The run
 * pauses with a permission request instead of failing; a resume runs the step
 * again under a new lease, so the denied completion is never delivered.
 */
class ConversationPermissionRequired extends Error {
  constructor(
    readonly step: number,
    readonly permission: ChatPermissionRequest,
  ) {
    super("conversation_permission_required");
  }
}

const MAX_CONVERSATION_STEPS = 8;

export async function runConversation(
  controlSessionId: ControlSessionId,
  env: Env,
  placement: OrganisationExecutionScope,
  scope: ConversationScope,
  initial: RunningConversation,
  initialRevision: number,
  model: OrganisationModelRoute,
  caseActor: ConversationCaseActor,
  actorIdentity: string,
): Promise<
  | { ok: true; conversation: Conversation }
  | { ok: false; error: ConversationExecutionFailure }
> {
  let conversation: Conversation = initial;
  let revision = initialRevision;
  const work = initial.work;
  let turnUsage = emptyConversationModelUsage();
  // The language that the person chose for Kiji Pantry (Plan 101, D8). One
  // read for the request, beside the first step's authorization.
  let answerLanguageRead: Promise<Language> | null = null;
  // Each step runs in a new Session of the chat's Case. The record of the
  // agent's own actions is kept by Case, so each step reads it.
  const chatCase = await deriveDirectCaseIdentities(actorIdentity);
  if (!chatCase.ok) throw new Error(chatCase.error.code);
  try {
    for (
      let step = work.stream.step;
      step < MAX_CONVERSATION_STEPS;
      step += 1
    ) {
      const requestId = parseRequestId(work.requestId);
      if (!requestId.ok) throw new Error("chat_identity_invalid");
      const authorityStartedAt = Date.now();
      // These reads share the captured scope and have no dependency on each
      // other. No prompt or Actor work is admitted until authorization succeeds.
      const [current, membershipRevision, answerLanguage] = await Promise.all([
        authorizeConversationExecution(
          env,
          placement,
          scope,
          controlSessionId,
          conversation,
        ),
        readActiveOrganisationMembershipRevision({
          db: placement.database,
          organisationId: scope.organisationId,
        }),
        (answerLanguageRead ??= organisationServices
          .use()
          .readPersonLanguage(env.DB, scope.userId)),
      ]);
      traceConversationPreparation(
        requestId.value,
        scope,
        "authorization_and_setup",
        authorityStartedAt,
      );
      if (!current.ok) {
        await interruptConversation(
          env,
          placement,
          scope,
          conversation.id,
          work.requestId,
          work.lease,
        );
        return current;
      }
      if (membershipRevision === null)
        throw new ConversationGenerationFailure(
          chatText("The workspace must be active before its AI can run."),
        );
      const authority = buildControlAuthority({
        organisationId: scope.organisationId,
        requesterPersonId: current.membership.personId,
        userId: scope.userId,
        membershipRevision,
        role: current.membership.role,
      }).requestAuthority;
      const stableIdentity = conversationStepIdentity(
        actorIdentity,
        work.lease,
        step,
      );
      const turnIdentity = await deriveDirectCaseIdentities(stableIdentity);
      if (!turnIdentity.ok) throw new Error(turnIdentity.error.code);
      const prompt =
        current.access.access.kind === "workspace_canvas"
          ? workspaceCanvasPrompt(
              conversation,
              current.access.access.documentId,
              answerLanguage,
            )
          : conversationPrompt(
              conversation,
              {
                surfaceObservation: screenObservationReachesModel(
                  current.access.access,
                  conversation,
                ),
              },
              answerLanguage,
              // The lines of this person's own requests in this chat: the
              // reader rule of the Case journal. A read, so an idle chat
              // writes nothing. The lines of this step's own Session stay
              // out: a step that runs again after a lost process then
              // builds the prompt that its Session accepted.
              await listActivity({
                db: placement.database,
                organisationId: scope.organisationId,
                readerKey: activityReaderKey(authority),
                role: null,
                caseId: String(chatCase.value.caseId),
                pageCommands: false,
                exceptSessionId: String(turnIdentity.value.sessionId),
                limit: ACTIVITY_PROMPT_LINES,
              }),
            );
      // A person outside the Organisation wrote each page that the prompt
      // carries. The Session records each one before inference (Plan 89).
      const promptPages =
        current.access.access.kind === "workspace_canvas"
          ? []
          : promptDocuments(conversation).map(documentRead);
      if (
        !(await bindConversationTurnAccess(
          placement.database,
          scope,
          conversation.id,
          turnIdentity.value.sessionId,
          `turn_trigger_${turnIdentity.value.digest}`,
          controlSessionId,
        ))
      )
        return { ok: false, error: { kind: "conflict" } };
      const userMessage = currentUserMessage(conversation);
      // The reply reaches each reader of the conversation, so that whole
      // audience must be able to receive the optional context that the turn
      // is shown: Memory, and search results from other Cases and files.
      const destinationMayReceive = conversationAudienceGate(
        placement.database,
        placement.accountAccess,
        scope,
        conversation.id,
      );
      const result = await processConversationCaseCommand(
        env,
        {
          scope: placement,
          organisationId: scope.organisationId,
          requestId: requestId.value,
          stableIdentity,
          triggerSource: {
            kind: "api",
            commandId: `request_chat_${work.lease}_${step}`,
          },
          content: {
            kind: "user_message",
            message: await chatUserMessage(
              env.ARCHIVE,
              scope.organisationId,
              userMessage.text,
              userMessage.attachments,
            ),
          },
          purpose: conversation.title,
          principal: {
            kind: "human",
            principalId: current.membership.personId,
          },
          requestAuthority: authority,
          receivedAt: Date.now(),
          role: "coordinator",
          objective: prompt,
          documents: promptPages,
          projectContext: currentProjectSnapshot(conversation),
          delivery: { kind: "none" },
          requiredModelRoute: model,
          thinkingLevel: turnChatEffort(model, conversation.effort),
          browserContext: currentUserBrowserContext(conversation),
          surfaceContext: currentUserSurfaceContext(conversation),
          // A turn of a Portal conversation is offered the accepted Memory
          // that applies to Portal chats.
          memoryReader: memoryService.use().createTurnMemoryReader({
            env,
            execution: placement,
            organisationId: scope.organisationId,
            subjects: { applicability: [{ kind: "portal_chat" }] },
            destinationMayReceive,
            now: Date.now(),
          }),
          destinationMayReceive,
        },
        actorIdentity,
        caseActor,
      );
      if (!result.ok && result.error.code === "conversation_turn_running")
        return { ok: false, error: { kind: "turn_pending" } };
      const stored = await conversationAfterStep({
        placement,
        scope,
        conversation,
        revision,
        work,
        step,
      });
      if (stored.kind === "moved") {
        // The chat no longer runs this step. A failed step settles as a
        // failure where its request still waits for one.
        if (!result.ok) throw conversationCommandFailure(result.error);
        return stored.outcome;
      }
      conversation = stored.conversation;
      revision = stored.revision;
      // The step ended, with an answer or with a failure. The person's rights
      // are read again before anything of it is used.
      const [reauthorized, revisionNow] = await Promise.all([
        authorizeConversationExecution(
          env,
          placement,
          scope,
          controlSessionId,
          conversation,
        ),
        readActiveOrganisationMembershipRevision({
          db: placement.database,
          organisationId: scope.organisationId,
        }),
      ]);
      if (!reauthorized.ok) {
        await interruptConversation(
          env,
          placement,
          scope,
          conversation.id,
          work.requestId,
          work.lease,
        );
        return reauthorized;
      }
      // A change of the settings, such as an Allow in another chat, moves the
      // configuration version, and each check of the step holds the version
      // of its start. The person still has the right to run this chat, so the
      // step starts again one time, as a new step with the authority that the
      // person has now. Nothing of the earlier step is delivered.
      if (
        (revisionNow !== membershipRevision ||
          reauthorized.membership.role !== current.membership.role ||
          reauthorized.membership.personId !== current.membership.personId) &&
        (result.ok || !failureNamesItsCause(result.error))
      ) {
        const code = result.ok
          ? "step_authority_superseded"
          : result.error.code;
        const again = stepStartedAgain(conversation, work.requestId);
        if (step + 1 >= MAX_CONVERSATION_STEPS || again.before)
          throw supersededAuthorityFailure(code);
        const restarted = await persistCompletedConversationStep({
          env,
          placement,
          scope,
          conversation: normalizeConversationTimeline({
            ...conversation,
            work: await nextRunningWork(actorIdentity, work, step + 1),
            timeline: [...conversationTimeline(conversation), again.event],
          }),
          revision,
          lease: work.lease,
          completedStep: step,
        });
        if (restarted === null)
          return { ok: false, error: { kind: "conflict" } };
        conversation = restarted.conversation;
        revision = restarted.revision;
        if (conversation.work.kind === "failed")
          return { ok: true, conversation };
        traceLog("chat.step_started_again", {
          requestId: requestId.value,
          organisation_id: scope.organisationId,
          conversation_id: conversation.id,
          step,
          error_code: code,
        });
        continue;
      }
      if (!result.ok) throw conversationCommandFailure(result.error);
      if (result.value.kind !== "completed")
        throw unfinishedResponseFailure(`case_path:${result.value.kind}`);
      turnUsage = addConversationModelUsage(
        turnUsage,
        result.value.completion.modelUsage,
      );
      // The agent asked a person for what this step lacked. The step's
      // answer is not delivered; it runs again after an owner or admin
      // allows the request.
      const asked = await readPendingSessionPermissionRequest(
        placement.database,
        scope.organisationId,
        result.value.sessionId,
      );
      if (asked !== null)
        throw new ConversationPermissionRequired(
          step,
          agentChatPermission(asked),
        );
      const action = writtenDocumentationAction(
        completedChatAction(
          result.value.completion,
          requestWasSteered(conversation, work.requestId),
        ),
        timelineVisibleMessages(conversation),
      );
      const binding = await FlowBinding.restore(
        result.value.completion.flowBinding,
      );
      if (!binding.ok)
        throw new ConversationGenerationFailure(
          chatText(
            "The AI response is missing its data-flow receipt. Retry the response.",
          ),
        );
      const actionSink = chatActionFlowSink(
        action.ok ? action.value : { kind: "reply", text: action.error },
        authority,
      );
      if (
        actionSink.kind !== "conversation_delivery" &&
        actionSink.kind !== "tool_effect"
      )
        throw new Error("chat_action_sink_invalid");
      const sink = await decideChatFlowSink(
        placement.database,
        placement.accountAccess,
        binding.value,
        authority,
        actionSink,
      );
      if (sink.kind === "deny" || sink.kind === "approval_required") {
        const permission = await chatPermissionRequest(
          placement.database,
          scope,
          action,
          actionSink,
          work.requestId,
          step,
        );
        if (permission !== null)
          throw new ConversationPermissionRequired(step, permission);
      }
      if (sink.kind !== "allow")
        throw new ConversationGenerationFailure(
          sink.kind === "deny" || sink.kind === "approval_required"
            ? chatFlowDenialMessage(action, sink)
            : chatText(
                "The response’s source access could not be verified. Keep this chat private.",
              ),
        );
      const messages = [...timelineVisibleMessages(conversation)];
      const documents = [...conversation.documents];
      let timeline = conversationTimeline(conversation);
      const surfaceTimeline = await appendBakerySurfaceTimelineEvents({
        db: placement.database,
        scope,
        conversation,
        timeline,
      });
      timeline = await appendConfirmedSourceContexts(
        env,
        placement,
        scope,
        conversation,
        surfaceTimeline.timeline,
      );
      let finished = false;
      if (!action.ok) {
        messages.push({
          kind: "context",
          id: crypto.randomUUID(),
          text: action.error,
        });
      } else {
        switch (action.value.kind) {
          case "question": {
            const id = crypto.randomUUID();
            const question = action.value.question;
            const text = [question.title, question.description]
              .filter(Boolean)
              .join("\n\n");
            messages.push({ kind: "assistant", id, text });
            timeline = [
              ...timeline,
              buildAssistantTimelineEvent({
                eventId: id,
                sequence: nextTimelineSequence(timeline),
                requestId: work.requestId,
                createdAt: Date.now(),
                text,
                question,
              }),
            ];
            finished = true;
            break;
          }
          case "reply":
            messages.push({
              kind: "assistant",
              id: crypto.randomUUID(),
              text: action.value.text,
            });
            finished = true;
            break;
          case "read_documentation": {
            const tool = documentationTool(
              action.value.url,
              work.requestId,
              step,
            );
            timeline = appendToolStartedTimelineEvent(
              timeline,
              work.requestId,
              tool,
            );
            const fetched = await readChatDocumentation(
              [action.value.url],
              createWorkerMessageLinkEgress(
                env.MESSAGE_LINK_FETCH,
                placement.placement,
              ),
            );
            const summary = fetched.ok
              ? chatText("Read {url}", { url: action.value.url })
              : chatText("Could not read {url}", { url: action.value.url });
            const receipt: ChatReceiptReference = {
              receiptId: `receipt_${work.requestId}_${step}`,
              state: fetched.ok ? "succeeded" : "failed",
              summary,
            };
            timeline = appendToolSettledTimelineEvent(
              timeline,
              work.requestId,
              tool,
              fetched.ok ? "succeeded" : "failed",
              receipt.summary,
              receipt,
            );
            messages.push({
              kind: "activity",
              id: crypto.randomUUID(),
              text: summary,
            });
            if (!fetched.ok)
              messages.push({
                kind: "context",
                id: crypto.randomUUID(),
                text: fetched.error.reason,
              });
            else {
              for (const document of fetched.value) {
                const existing = documents.findIndex(
                  documentHasUrl.bind(null, document.url),
                );
                if (existing >= 0) documents.splice(existing, 1);
                documents.push(document);
              }
              while (documents.length > 8) documents.shift();
            }
            break;
          }
        }
      }
      if (step === 7 && !finished) {
        messages.push({
          kind: "assistant",
          id: crypto.randomUUID(),
          text: chatText(
            "I’ve saved the documentation and checks so far. Send a more specific API reference or ask me to continue researching.",
          ),
        });
        finished = true;
      }
      const nextWork = finished
        ? ({ kind: "ready" } as const)
        : await nextRunningWork(actorIdentity, work, step + 1);
      conversation = normalizeConversationTimeline({
        lineage: conversation.lineage,
        historyBindings: conversation.historyBindings,
        id: conversation.id,
        title: conversation.title,
        modelRoute: conversation.modelRoute,

        documents,
        completedRequests: finished
          ? [...conversation.completedRequests, work.requestId]
          : conversation.completedRequests,
        work: nextWork,
        timeline: finished
          ? appendModelUsageToLatestAssistant(
              appendMessageTimelineEvents(
                conversation,
                messages,
                timeline,
                work.requestId,
              ),
              work.requestId,
              turnUsage,
            )
          : appendMessageTimelineEvents(
              conversation,
              messages,
              timeline,
              work.requestId,
            ),
        pendingInputs: conversation.pendingInputs,
        latestSequence: conversation.latestSequence,
        lastReadSequence: conversation.lastReadSequence,
        surfaceEventCursor: surfaceTimeline.cursor,
        draftText: conversation.draftText,
        draftUpdatedAt: conversation.draftUpdatedAt,
        effort: conversation.effort,
      });
      const completedStream = await deriveConversationTurnStream(
        stableIdentity,
        step,
      );
      if (!completedStream.ok) throw new Error(completedStream.error.code);
      conversation = await bindCompletedChatHistory(
        env,
        scope,
        conversation,
        work.requestId,
        result.value.sessionId,
        completedStream.value.turnId,
        finished,
      );
      const sharedAccess = await authorizeConversation(
        placement.database,
        scope,
        conversation.id,
      );
      if (sharedAccess !== null && sharedAccess.access.kind !== "private") {
        const members =
          sharedAccess.access.kind === "workspace_canvas"
            ? await listOrganisationMembers({
                db: placement.database,
                organisationId: scope.organisationId,
              })
            : await listProjectMembers(
                placement.database,
                scope,
                sharedAccess.access.sharedProjectId,
              );
        if (members === null)
          throw new ConversationGenerationFailure(
            chatText(
              "Project access changed before the response could be delivered.",
            ),
          );
        const disclosure = await checkConversationDisclosure(
          env,
          placement,
          scope,
          conversation,
          members.map(sharedMemberUserId),
          "completed_step",
        );
        if (disclosure.kind === "rejected")
          throw new ConversationGenerationFailure(
            chatText(
              "This response includes context that cannot be shared with every project member. Continue in a private chat.",
            ),
          );
      }
      const persisted = await persistCompletedConversationStep({
        env,
        placement,
        scope,
        conversation,
        revision,
        lease: work.lease,
        completedStep: step,
      });
      if (persisted === null) return { ok: false, error: { kind: "conflict" } };
      conversation = persisted.conversation;
      revision = persisted.revision;
      if (finished || conversation.work.kind === "failed")
        return { ok: true, conversation };
    }
  } catch (error) {
    if (error instanceof ConversationPermissionRequired) {
      const paused = await settleConversationPermission({
        placement,
        scope,
        conversationId: conversation.id,
        requestId: work.requestId,
        lease: work.lease,
        step: error.step,
        permission: error.permission,
      });
      if (paused === null) return { ok: false, error: { kind: "conflict" } };
      return { ok: true, conversation: paused };
    }
    // Transport/storage failures leave the durable obligation pending. A retry
    // reads the canonical completed turn and never repeats its model/tools.
    if (!(error instanceof ConversationGenerationFailure)) throw error;
    const failedRequest = parseRequestId(work.requestId);
    if (failedRequest.ok)
      traceConversationFailure(
        failedRequest.value,
        scope,
        conversation.id,
        error,
      );
    let message = error.message;
    if (model.keySource === "organisation_subscription") {
      const connection = await readOrganisationCodexConnection({
        env,
        organisationId: scope.organisationId,
        now: Date.now(),
        reconcile: false,
      });
      if (
        connection.ok &&
        connection.value.kind === "action_required" &&
        (connection.value.reason === "account_unavailable" ||
          connection.value.reason === "authorization_expired")
      )
        message = chatText(
          "Your ChatGPT connection needs to be reconnected. Open Integrations → AI account, reconnect ChatGPT, then retry.",
        );
    }
    const failed = await settleConversationFailure({
      env,
      placement,
      scope,
      conversationId: conversation.id,
      requestId: work.requestId,
      lease: work.lease,
      message,
    });
    if (failed === null) return { ok: false, error: { kind: "conflict" } };
    return { ok: true, conversation: failed };
  }
  throw new Error("chat_turn_unsettled");
}

function traceConversationPreparation(
  requestId: RequestId,
  scope: ConversationScope,
  phase: "authorization_and_setup",
  startedAt: number,
): void {
  traceLog("chat.preparation_timing", {
    requestId,
    organisation_id: scope.organisationId,
    phase,
    started_at: startedAt,
    duration_ms: Date.now() - startedAt,
  });
}

/**
 * The conversation as it is stored when a step ended. `moved`: the chat no
 * longer runs this step under this lease, because a person stopped the
 * request or another run took the chat on. The outcome is the stored
 * conversation of a stopped request, and a conflict for each other move.
 */
async function conversationAfterStep(input: {
  readonly placement: OrganisationExecutionScope;
  readonly scope: ConversationScope;
  readonly conversation: Conversation;
  readonly revision: number;
  readonly work: RunningConversation["work"];
  readonly step: number;
}): Promise<
  | {
      readonly kind: "runs";
      readonly conversation: Conversation;
      readonly revision: number;
    }
  | {
      readonly kind: "moved";
      readonly outcome:
        | { ok: true; conversation: Conversation }
        | { ok: false; error: ConversationExecutionFailure };
    }
> {
  const conflict = {
    kind: "moved",
    outcome: { ok: false, error: { kind: "conflict" } },
  } as const;
  const latest = await readConversation(
    input.placement.database,
    input.scope,
    input.conversation.id,
  );
  if (latest === null) return conflict;
  if (
    latest.conversation.work.kind !== "running" ||
    latest.conversation.work.lease !== input.work.lease
  )
    return conversationTimeline(latest.conversation).some(
      timelineEventCancelsRequest.bind(null, input.work.requestId),
    )
      ? {
          kind: "moved",
          outcome: { ok: true, conversation: latest.conversation },
        }
      : conflict;
  if (latest.revision === input.revision)
    return {
      kind: "runs",
      conversation: input.conversation,
      revision: input.revision,
    };
  return latest.conversation.work.stream.step === input.step
    ? {
        kind: "runs",
        conversation: latest.conversation,
        revision: latest.revision,
      }
    : conflict;
}

/**
 * The note of a step that started again because the settings of the
 * Organisation changed, and whether this request has one already: a request
 * starts again one time.
 */
function stepStartedAgain(
  conversation: Conversation,
  requestId: string,
): {
  readonly before: boolean;
  readonly event: ReturnType<typeof conversationTimeline>[number];
} {
  const timeline = conversationTimeline(conversation);
  const eventId = `started_again_${requestId}`;
  return {
    before: timeline.some((event) => event.eventId === eventId),
    event: {
      kind: "activity",
      eventId,
      sequence: nextTimelineSequence(timeline),
      requestId,
      createdAt: Date.now(),
      text: chatText(
        "The settings of this workspace changed while the AI was working. The response started again with the current settings.",
      ),
    },
  };
}

type PersistedConversationStep = {
  readonly conversation: Conversation;
  readonly revision: number;
};

async function persistCompletedConversationStep(input: {
  readonly placement: OrganisationExecutionScope;
  readonly env: Env;
  readonly scope: ConversationScope;
  readonly conversation: Conversation;
  readonly revision: number;
  readonly lease: string;
  readonly completedStep: number;
}): Promise<PersistedConversationStep | null> {
  let conversation = input.conversation;
  let revision = input.revision;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const saved = await saveConversation(
      input.placement,
      input.scope.userId,
      conversation,
      revision,
    );
    if (saved.kind === "saved") return { conversation, revision: revision + 1 };
    const latest = await readConversation(
      input.placement.database,
      input.scope,
      conversation.id,
    );
    if (
      latest === null ||
      latest.conversation.work.kind !== "running" ||
      latest.conversation.work.lease !== input.lease ||
      latest.conversation.work.stream.step !== input.completedStep
    )
      return null;
    if (saved.kind === "capacity") {
      const active = latest.conversation.work;
      const blocked: Conversation = {
        ...latest.conversation,
        work: {
          kind: "failed",
          requestId: active.requestId,
          error: chatText(
            "This chat has reached its storage limit. Your saved response is available to download. Start a new chat to continue.",
          ),
          recovery: {
            kind: "projection_capacity",
            lease: active.lease,
            stream: active.stream,
          },
        },
      };
      const terminal = await saveConversation(
        input.placement,
        input.scope.userId,
        blocked,
        latest.revision,
      );
      if (terminal.kind === "saved")
        return { conversation: blocked, revision: latest.revision + 1 };
      if (terminal.kind === "capacity")
        throw new Error("conversation_terminal_headroom_exhausted");
      revision = latest.revision;
      continue;
    }
    conversation = normalizeConversationTimeline({
      ...conversation,
      title: latest.conversation.title,
      pendingInputs: latest.conversation.pendingInputs,
      lastReadSequence: Math.max(
        conversation.lastReadSequence,
        latest.conversation.lastReadSequence,
      ),
      draftText: latest.conversation.draftText,
      draftUpdatedAt: latest.conversation.draftUpdatedAt,
    });
    revision = latest.revision;
  }
  return null;
}

export async function conversationStreamIdentity(
  actorIdentity: string,
  lease: string,
  step: number,
): Promise<
  | {
      readonly ok: true;
      readonly value: Variant<Conversation["work"], "running">["stream"];
    }
  | { readonly ok: false; readonly error: string }
> {
  const derived = await deriveConversationTurnStream(
    conversationStepIdentity(actorIdentity, lease, step),
    step,
  );
  return derived.ok
    ? { ok: true, value: derived.value }
    : { ok: false, error: derived.error.code };
}

function conversationStepIdentity(
  actorIdentity: string,
  lease: string,
  step: number,
): string {
  return `${actorIdentity}:${lease}:${step}`;
}

/** A page of the prompt as the turn's command names it, with no text. */
function documentRead(document: ConversationDocument): ChatDocumentRead {
  return { url: document.url, sha256: document.sha256 };
}
