import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type {
  ChatOrigin,
  ScreenRelevanceChoice,
  ScreenRelevanceRequest,
  ScreenRelevanceView,
} from "@kiji-kinetics/control-api";
import { surfaceAreaTitle } from "@kiji-kinetics/control-api";
import { bytesToHex } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { SerializedFlowLabel } from "@kiji-kinetics/authority/policy/information-flow/types";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationCommandFailure } from "@kiji-kinetics/tenancy/actors/organisation/types";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { ScreenRelevanceState } from "@kiji-kinetics/area-integrations-contract/server/screen-relevance";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { createCurrentSourceFlowLabel } from "@kiji-kinetics/authority/policy/information-flow/source-labels";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  timelineVisibleMessages,
  type Conversation,
} from "@kiji-kinetics/conversation/chat/conversation";
import type { AuthorizedConversation } from "@kiji-kinetics/conversation/chat/conversation-access";
import { checkConversationDisclosure } from "@kiji-kinetics/conversation/chat/conversation-disclosure";
import { conversationOrigin } from "@kiji-kinetics/conversation/chat/origin";
import { admitScreenObservation } from "./screen-observation-admission";
import type {
  ConversationScope,
  StoredConversation,
} from "@kiji-kinetics/conversation/chat/store";

/** The last answer of the chat that Jev reads, in characters. */
const LAST_ANSWER_CHARACTERS = 1_000;

type ScreenRelevanceError = Readonly<{
  code: "screen_relevance_label_unavailable";
}>;

/**
 * The RPC methods of the Organisation Actor that the composer's relevance
 * check calls: one check through Jev and the person's choice afterwards.
 * `OrganisationDO`, the class of the Worker, implements them.
 */
export interface OrganisationScreenRelevanceRpc {
  checkScreenRelevance(
    input: Readonly<{
      organisationId: OrganisationId;
      checkId: string;
      userId: string;
      conversationId: string;
      surface: string;
      authority: Variant<RequestAuthority, "control">;
      state: ScreenRelevanceState;
      /** The joined label of the draft, the chat answer and the page. */
      label: SerializedFlowLabel;
    }>,
  ): Promise<
    Result<
      Extract<ScreenRelevanceView, Readonly<{ offerNewChat: boolean }>>,
      | OrganisationCommandFailure
      | Readonly<{
          code:
            | "switch_off"
            | "key_unavailable"
            | "label_invalid"
            | "disclosure_denied"
            | "budget_refused"
            | "jev_failed";
        }>
    >
  >;
  decideScreenRelevance(
    input: Readonly<{
      organisationId: OrganisationId;
      checkId: string;
      userId: string;
      choice: ScreenRelevanceChoice;
    }>,
  ): Promise<
    Result<null, OrganisationCommandFailure | Readonly<{ code: string }>>
  >;
}

/** The Organisation Actor as the relevance check calls it. */
type ScreenRelevanceOrganisationActor = PlacedActorRpc &
  OrganisationScreenRelevanceRpc;

/**
 * The Jev relevance check of the composer (Plan 87 section 3A). The audience
 * rule of section 4 runs first: a page that the chat's readers may not
 * receive sends no request to Jev. The Organisation Actor then checks the
 * Screen relevance switch and the TypeSafe authority, reserves the budget,
 * calls Jev and records a hint or a question. Jev only suggests a page.
 */
export async function checkScreenRelevance(
  env: Env,
  input: Readonly<{
    placement: OrganisationExecutionScope;
    scope: ConversationScope;
    authority: Variant<RequestAuthority, "control">;
    access: AuthorizedConversation;
    stored: StoredConversation;
    request: ScreenRelevanceRequest;
  }>,
): Promise<Result<ScreenRelevanceView, ScreenRelevanceError>> {
  if (input.access.access.kind === "workspace_canvas") return refused("canvas");
  const admission = admitScreenObservation(
    input.stored.sharing.visibility === "private"
      ? { kind: "private" }
      : { kind: "shared" },
    input.request.observation,
  );
  if (admission.kind === "withheld") return refused(admission.reason);
  const conversation = input.stored.conversation;
  // Jev reads the last answer, so the sender must be a reader of the chat's
  // history, as when they open it.
  const disclosure = await checkConversationDisclosure(
    env,
    input.placement,
    input.scope,
    conversation,
    [input.scope.userId],
    "viewing",
  );
  if (disclosure.kind === "rejected")
    return refused("chat_history_unavailable");
  // The draft, the page and the answer are what the sender typed, saw and
  // may read, so each one carries the sender's own label.
  const label = await createCurrentSourceFlowLabel({
    kind: "ingress",
    db: input.placement.database,
    authority: input.authority,
  });
  if (!label.ok)
    return { ok: false, error: { code: "screen_relevance_label_unavailable" } };
  const observation = input.request.observation;
  const organisation =
    await requireActiveOrganisationActorAtScope<ScreenRelevanceOrganisationActor>(
      {
        env,
        scope: input.placement,
        now: Date.now(),
      },
    );
  const checked = await organisation.checkScreenRelevance({
    organisationId: input.scope.organisationId,
    checkId: newCheckId(),
    userId: input.scope.userId,
    conversationId: conversation.id,
    surface: observation.surface,
    authority: input.authority,
    state: relevanceState(conversation, input.request),
    label: label.value.toJSON(),
  });
  if (!checked.ok) return { ok: true, value: { kind: "unavailable" } };
  return { ok: true, value: checked.value };
}

function relevanceState(
  conversation: Conversation,
  request: ScreenRelevanceRequest,
): ScreenRelevanceState {
  const observation = request.observation;
  return {
    draft: request.draft,
    chatOrigin: originLabel(conversationOrigin(conversation)),
    lastAnswer: lastAnswer(conversation),
    page: {
      title: observation.title,
      area: surfaceAreaTitle(observation.area),
      record: observation.record?.label ?? null,
      // Section titles only: no table row and no fact value.
      sections: observation.view.map(sectionTitle),
    },
  };
}

function sectionTitle(section: Readonly<{ title: string }>): string {
  return section.title;
}

function originLabel(origin: ChatOrigin | null): string | null {
  if (origin === null) return null;
  const page = `${surfaceAreaTitle(origin.area)} › ${origin.title}`;
  return origin.record === null ? page : `${page} › ${origin.record.label}`;
}

function lastAnswer(conversation: Conversation): string | null {
  const messages = timelineVisibleMessages(conversation);
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.kind === "assistant" && message.text.trim().length > 0)
      return message.text.slice(0, LAST_ANSWER_CHARACTERS);
  }
  return null;
}

function newCheckId(): string {
  return `src_${bytesToHex(crypto.getRandomValues(new Uint8Array(16)))}`;
}

function refused(
  reason: Variant<ScreenRelevanceView, "refused">["reason"],
): Result<ScreenRelevanceView, never> {
  return { ok: true, value: { kind: "refused", reason } };
}

/** The person's choice for a hint or a question that they saw. */
export async function recordScreenRelevanceChoice(
  env: Env,
  input: Readonly<{
    placement: OrganisationExecutionScope;
    scope: ConversationScope;
    checkId: string;
    choice: ScreenRelevanceChoice;
  }>,
): Promise<
  Result<null, Readonly<{ code: "screen_relevance_check_not_found" }>>
> {
  const organisation =
    await requireActiveOrganisationActorAtScope<ScreenRelevanceOrganisationActor>(
      {
        env,
        scope: input.placement,
        now: Date.now(),
      },
    );
  const decided = await organisation.decideScreenRelevance({
    organisationId: input.scope.organisationId,
    checkId: input.checkId,
    userId: input.scope.userId,
    choice: input.choice,
  });
  return decided.ok
    ? { ok: true, value: null }
    : { ok: false, error: { code: "screen_relevance_check_not_found" } };
}
