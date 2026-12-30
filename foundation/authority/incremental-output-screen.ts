import type { ChannelId } from "@kiji-kinetics/kernel/ids";
import {
  containsInternalModelProtocol,
  detectSensitiveEntities,
  isSlackDirectMessage,
  trailingInternalModelProtocolStart,
} from "./redaction";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";

export type IncrementalScreenState =
  | { kind: "streaming"; pending: string; context: string }
  | { kind: "held" }
  | { kind: "complete" };

type IncrementalScreenDecision =
  | { action: "release"; text: string; state: IncrementalScreenState }
  | { action: "buffer"; state: IncrementalScreenState }
  | {
      action: "hold";
      state: Variant<IncrementalScreenState, "held">;
    };

const MAX_CANDIDATE_CHARS = 256;
const CONTEXT_CHARS = 256;
const HELD: IncrementalScreenDecision = {
  action: "hold",
  state: { kind: "held" },
};

export function initialIncrementalScreenState(): IncrementalScreenState {
  return { kind: "streaming", pending: "", context: "" };
}

export function screenIncrementalOutput(input: {
  state: IncrementalScreenState;
  chunk: string;
  channelId: ChannelId;
  terminal: boolean;
}): IncrementalScreenDecision {
  switch (input.state.kind) {
    case "held":
      return HELD;
    case "complete":
      return { action: "buffer", state: input.state };
    case "streaming":
      return screenStreamingState(
        input.state,
        input.chunk,
        input.channelId,
        input.terminal,
      );
    default:
      return assertNever(input.state);
  }
}

function screenStreamingState(
  state: Variant<IncrementalScreenState, "streaming">,
  chunk: string,
  channelId: ChannelId,
  terminal: boolean,
): IncrementalScreenDecision {
  const combined = `${state.pending}${chunk}`;
  const internalProtocolStart = trailingInternalModelProtocolStart(combined);
  if (
    containsInternalModelProtocol(combined) ||
    (terminal && internalProtocolStart < combined.length)
  )
    return HELD;
  if (isSlackDirectMessage(channelId))
    return releasePrivateOutput(
      state,
      combined,
      internalProtocolStart,
      terminal,
    );
  const checked = `${state.context}${combined}`;
  for (const entity of detectSensitiveEntities(checked))
    if (entity.end > state.context.length) return HELD;
  if (terminal)
    return combined.length === 0
      ? { action: "buffer", state: { kind: "complete" } }
      : { action: "release", text: combined, state: { kind: "complete" } };
  const candidateStart = Math.min(
    possibleCandidateStart(combined),
    internalProtocolStart,
  );
  const pending = combined.slice(candidateStart);
  if (pending.length > MAX_CANDIDATE_CHARS) return HELD;
  return released(state, combined.slice(0, candidateStart), pending);
}

function released(
  state: Variant<IncrementalScreenState, "streaming">,
  text: string,
  pending: string,
): IncrementalScreenDecision {
  const next: Variant<IncrementalScreenState, "streaming"> = {
    kind: "streaming",
    pending,
    context: `${state.context}${text}`.slice(-CONTEXT_CHARS),
  };
  return text.length === 0
    ? { action: "buffer", state: next }
    : { action: "release", text, state: next };
}

function possibleCandidateStart(text: string): number {
  return Math.min(
    lastWhitespaceIndex(text) + 1,
    trailingPaymentCandidateStart(text),
  );
}

function lastWhitespaceIndex(text: string): number {
  for (let index = text.length - 1; index >= 0; index -= 1) {
    const character = text[index];
    if (character !== undefined && /\s/u.test(character)) return index;
  }
  return -1;
}

function trailingPaymentCandidateStart(text: string): number {
  let index = text.length;
  let digits = 0;
  while (index > 0) {
    const character = text[index - 1];
    if (character === undefined || !/[0-9 -]/u.test(character)) break;
    if (/\d/u.test(character)) digits += 1;
    index -= 1;
  }
  return digits === 0 ? text.length : index;
}

function releasePrivateOutput(
  state: Variant<IncrementalScreenState, "streaming">,
  combined: string,
  internalProtocolStart: number,
  terminal: boolean,
): IncrementalScreenDecision {
  if (internalProtocolStart < combined.length)
    return released(
      state,
      combined.slice(0, internalProtocolStart),
      combined.slice(internalProtocolStart),
    );
  if (!terminal) return released(state, combined, "");
  return combined.length === 0
    ? { action: "buffer", state: { kind: "complete" } }
    : { action: "release", text: combined, state: { kind: "complete" } };
}
