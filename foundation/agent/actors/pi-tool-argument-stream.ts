import type { AssistantMessageEvent } from "@earendil-works/pi-ai";
import {
  StreamingJsonParser,
  type JsonChange,
} from "@earendil-works/pi-ai/utils/streaming-json";
import type { HarnessToolArgumentObserver } from "./embedded-harness";
import { isFoundToolCall, streamedArgument } from "./pi-found-tools";

type StreamingCall = {
  readonly parser: StreamingJsonParser;
  readonly value: Record<string, unknown>;
  /** The name of a found tool, as far as the model wrote it. */
  foundName: string;
};

/**
 * Reads the arguments of each tool call in one model stream as the model
 * writes them, for a `HarnessToolArgumentObserver` (Plan 40B phase 7). The
 * parser reports a number only when it ends, so a rect never shows a part
 * of a number. Only the top-level fields of the tool are read: the board edits
 * that the canvas draws have no nested ones.
 */
export class PiToolArgumentStream {
  readonly #observer: HarnessToolArgumentObserver;
  readonly #calls = new Map<number, StreamingCall>();

  constructor(observer: HarnessToolArgumentObserver) {
    this.#observer = observer;
  }

  accept(event: AssistantMessageEvent): void {
    switch (event.type) {
      case "toolcall_delta": {
        const block = event.partial.content[event.contentIndex];
        if (block?.type !== "toolCall") return;
        let call = this.#calls.get(event.contentIndex);
        if (call === undefined) {
          call = {
            parser: new StreamingJsonParser(),
            value: {},
            foundName: "",
          };
          this.#calls.set(event.contentIndex, call);
        }
        let changed = false;
        for (const change of call.parser.append(event.delta)) {
          const place = streamedArgument(block, change.path);
          if (place === null) continue;
          if (place.kind === "tool_name") {
            const name = written(call.foundName, change);
            if (typeof name === "string") call.foundName = name;
            continue;
          }
          call.value[place.key] = written(call.value[place.key], change);
          changed = true;
        }
        const name = isFoundToolCall(block) ? call.foundName : block.name;
        if (changed && block.id !== "" && name !== "")
          this.#observer.observe({
            callId: block.id,
            name,
            arguments: { ...call.value },
            complete: false,
          });
        return;
      }
      case "toolcall_end":
        this.#calls.delete(event.contentIndex);
        this.#observer.observe({
          callId: event.toolCall.id,
          name: event.toolCall.name,
          arguments: event.toolCall.arguments,
          complete: true,
        });
        return;
      case "error":
        this.#calls.clear();
        this.#observer.abandon();
        return;
      default:
        return;
    }
  }
}

/** The value of a field after one change: a string can arrive in parts. */
function written(before: unknown, change: JsonChange): unknown {
  if (change.kind === "set") return change.value;
  return `${typeof before === "string" ? before : ""}${change.text}`;
}
