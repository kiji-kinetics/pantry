import React from "react";
import {
  parseScreenRelevanceView,
  screenRelevanceObservation,
  SCREEN_RELEVANCE_MAX_DRAFT,
  SCREEN_RELEVANCE_MIN_DRAFT,
  SCREEN_RELEVANCE_PAUSE_MS,
  type ScreenRelevanceChoice,
  type ScreenRelevanceView,
} from "@kiji-kinetics/control-api";
import { controlMutation } from "@kiji-kinetics/control/portal/control-client";
import { captureSurfaceObservation } from "@kiji-kinetics/ui/features/surface-observation";
import type { Variant } from "@kiji-kinetics/type-utils";

function chatPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/chat`;
}

type ScreenSuggestion = Readonly<{
  organisationId: string;
  conversationId: string;
  surfaceSessionId: string;
  draft: string;
  view: Variant<ScreenRelevanceView, "quiet" | "hint" | "ask">;
  asked: boolean;
}>;

let suggestion: ScreenSuggestion | null = null;
const listeners = new Set<() => void>();

function publish(next: ScreenSuggestion | null): void {
  suggestion = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return unsubscribe.bind(null, listener);
}

function unsubscribe(listener: () => void): void {
  listeners.delete(listener);
}

function readSuggestion(): ScreenSuggestion | null {
  return suggestion;
}

export function useScreenSuggestion(): ScreenSuggestion | null {
  return React.useSyncExternalStore(subscribe, readSuggestion);
}

type ScreenCheckTarget = Readonly<{
  organisationId: string;
  conversationId: string | null;
  surfaceSessionId: string | null;
  draft: string;
  eligible: boolean;
}>;

export function useScreenRelevanceCheck(target: ScreenCheckTarget): void {
  const draft = target.draft.trim();
  React.useEffect(scheduleCheck.bind(null, { ...target, draft }), [
    target.organisationId,
    target.conversationId,
    target.surfaceSessionId,
    draft,
    target.eligible,
  ]);
}

function scheduleCheck(target: ScreenCheckTarget): () => void {
  const controller = new AbortController();
  if (
    !target.eligible ||
    target.conversationId === null ||
    target.surfaceSessionId === null ||
    target.draft.length < SCREEN_RELEVANCE_MIN_DRAFT ||
    target.draft.length > SCREEN_RELEVANCE_MAX_DRAFT ||
    (suggestion !== null &&
      suggestion.conversationId === target.conversationId &&
      suggestion.surfaceSessionId === target.surfaceSessionId &&
      suggestion.draft === target.draft)
  )
    return controller.abort.bind(controller);
  const timer = window.setTimeout(
    runCheck.bind(null, target, controller.signal),
    SCREEN_RELEVANCE_PAUSE_MS,
  );
  return cancelCheck.bind(null, timer, controller);
}

function cancelCheck(timer: number, controller: AbortController): void {
  window.clearTimeout(timer);
  controller.abort();
}

async function runCheck(
  target: ScreenCheckTarget,
  signal: AbortSignal,
): Promise<void> {
  const conversationId = target.conversationId;
  if (conversationId === null) return;
  const observation = captureSurfaceObservation(target.organisationId);
  if (
    observation === null ||
    observation.instance?.surfaceSessionId !== target.surfaceSessionId
  )
    return;
  let raw: unknown;
  try {
    raw = await controlMutation(
      `${chatPath(target.organisationId)}/conversations/${encodeURIComponent(conversationId)}/screen-relevance`,
      "POST",
      {
        draft: target.draft,
        observation: screenRelevanceObservation(observation),
      },
      undefined,
      { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` },
      signal,
    );
  } catch {
    return;
  }
  if (signal.aborted) return;
  const view = parseScreenRelevanceView(raw);
  if (view === null || view.kind === "refused" || view.kind === "unavailable") {
    publish(null);
    return;
  }
  publish({
    organisationId: target.organisationId,
    conversationId,
    surfaceSessionId: observation.instance.surfaceSessionId,
    draft: target.draft,
    view,
    asked: false,
  });
}

export function currentSuggestion(
  conversationId: string | null,
  surfaceSessionId: string | null,
  draft: string | null,
): ScreenSuggestion | null {
  const current = suggestion;
  if (
    current === null ||
    current.conversationId !== conversationId ||
    current.surfaceSessionId !== surfaceSessionId ||
    (draft !== null && current.draft !== draft.trim())
  )
    return null;
  return current;
}

export function holdForScreenQuestion(
  conversationId: string | null,
  surfaceSessionId: string | null,
  draft: string,
): boolean {
  const current = currentSuggestion(conversationId, surfaceSessionId, draft);
  if (current === null || current.view.kind !== "ask" || current.asked)
    return false;
  publish({ ...current, asked: true });
  return true;
}

export function settleScreenSuggestion(
  conversationId: string,
  attached: boolean,
): void {
  const current = suggestion;
  if (current === null || current.conversationId !== conversationId) return;
  publish(null);
  if (current.view.kind === "quiet") return;
  recordChoice(current, attached ? "attached" : "sent_without");
}

export function moveSuggestionToNewChat(): void {
  const current = suggestion;
  if (current === null) return;
  publish(null);
  recordChoice(current, "new_chat");
}

function recordChoice(
  current: ScreenSuggestion,
  choice: ScreenRelevanceChoice,
): void {
  const checkId = current.view.checkId;
  if (checkId === null) return;
  void controlMutation(
    `${chatPath(current.organisationId)}/conversations/${encodeURIComponent(current.conversationId)}/screen-relevance/${checkId}/choice`,
    "POST",
    { choice },
    undefined,
    { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` },
  ).catch(ignoreRecordFailure);
}

function ignoreRecordFailure(): void {
  return;
}
