import type { ConversationId } from "@kiji-kinetics/control-api";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";

type SubmissionLane = "send" | "queue" | "steer";

type Submission = Readonly<{
  lane: SubmissionLane;
  text: string;
  attempt: number;
}>;

type Submissions = ReadonlyMap<ConversationId, readonly Submission[]>;

type SubmissionEvent =
  | Readonly<{
      kind: "begin";
      conversationId: ConversationId;
      lane: SubmissionLane;
      text: string;
      attempt: number;
    }>
  | Readonly<{
      kind: "settle";
      conversationId: ConversationId;
      attempt: number;
    }>;

type SubmissionStep =
  | Readonly<{ kind: "moved"; submissions: Submissions }>
  | Readonly<{ kind: "refused"; reason: "lane_busy" }>;

function submissionStep(
  submissions: Submissions,
  event: SubmissionEvent,
): SubmissionStep {
  const running = submissions.get(event.conversationId) ?? [];
  const next = new Map(submissions);
  switch (event.kind) {
    case "begin": {
      if (running.some((submission) => submission.lane === event.lane))
        return { kind: "refused", reason: "lane_busy" };
      next.set(event.conversationId, [
        ...running,
        { lane: event.lane, text: event.text, attempt: event.attempt },
      ]);
      return { kind: "moved", submissions: next };
    }
    case "settle": {
      const kept = running.filter(
        (submission) => submission.attempt !== event.attempt,
      );
      if (kept.length === 0) next.delete(event.conversationId);
      else next.set(event.conversationId, kept);
      return { kind: "moved", submissions: next };
    }
  }
}

type SubmissionTicket = Readonly<{
  conversationId: ConversationId;
  attempt: number;
}>;

export class ComposerSubmissions {
  #submissions: Submissions = new Map();
  #attempts = 0;

  begin(
    conversationId: ConversationId,
    lane: SubmissionLane,
    text: string,
  ): SubmissionTicket | null {
    const attempt = ++this.#attempts;
    const step = submissionStep(this.#submissions, {
      kind: "begin",
      conversationId,
      lane,
      text,
      attempt,
    });
    if (step.kind === "refused") return null;
    this.#submissions = step.submissions;
    return { conversationId, attempt };
  }

  settle(ticket: SubmissionTicket | null): void {
    if (ticket === null) return;
    const step = submissionStep(this.#submissions, {
      kind: "settle",
      ...ticket,
    });
    if (step.kind === "moved") this.#submissions = step.submissions;
  }

  sending(conversationId: ConversationId | null): boolean {
    return this.#lanes(conversationId).some(
      (submission) => submission.lane === "send",
    );
  }

  holdsDraft(conversationId: ConversationId | null): boolean {
    return this.#lanes(conversationId).length > 0;
  }

  #lanes(conversationId: ConversationId | null): readonly Submission[] {
    return conversationId === null
      ? []
      : (this.#submissions.get(conversationId) ?? []);
  }
}

export function isOlderSnapshot(
  shown: Chat | null | undefined,
  incoming: Chat | null,
): boolean {
  return (
    shown != null &&
    incoming !== null &&
    shown.id === incoming.id &&
    incoming.revision < shown.revision
  );
}

export function withoutOutgoing(
  conversationId: ConversationId,
  state: Readonly<{
    outgoing: Readonly<{ conversationId: ConversationId }> | null;
  }>,
): Readonly<{ outgoing: null }> | null {
  return state.outgoing?.conversationId === conversationId
    ? { outgoing: null }
    : null;
}

type QueuedInput = Readonly<{ id: string; text: string }>;

export function restoreQueuedDraft(
  submittedText: string,
  message: string | null,
  state: Readonly<{ draft: string }>,
): Readonly<{ draft: string; error: string | null }> {
  return {
    draft: state.draft.length === 0 ? submittedText : state.draft,
    error: message,
  };
}

export function clearSubmittedDraft(
  text: string,
  state: Readonly<{ draft: string }>,
): Readonly<{ draft: string }> {
  return { draft: state.draft.trim() === text.trim() ? "" : state.draft };
}

export function toQueuedInput(
  input: Readonly<{ inputId: string; text: string }>,
): QueuedInput {
  return { id: input.inputId, text: input.text };
}

export function removeAcceptedQueue(
  id: string,
  state: Readonly<{ queued: readonly QueuedInput[] }>,
): Readonly<{ queued: readonly QueuedInput[] }> {
  return { queued: state.queued.filter((item) => item.id !== id) };
}
