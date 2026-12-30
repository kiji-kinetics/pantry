import { WorkerEntrypoint } from "cloudflare:workers";
import {
  containerRequest,
  exitRefusal,
  forwardChatGptRequest,
} from "@kiji-kinetics/agent/chatgpt-exit/forward";

export const MODEL_EXIT_EGRESS_HEADER = "x-e2e-model-exit-egress";

export const CHATGPT_EXIT_EGRESS_HEADER = "x-e2e-chatgpt-exit-egress";

export class ModelExitNetwork extends WorkerEntrypoint {
  override fetch(request: Request): Promise<Response> {
    const marked = new Request(request);
    marked.headers.set(MODEL_EXIT_EGRESS_HEADER, "1");
    return fetch(marked);
  }
}

export class ChatGptExitNetwork extends WorkerEntrypoint {
  override async fetch(request: Request): Promise<Response> {
    const handOver = containerRequest(request);
    if (handOver === null)
      return exitRefusal(403, "chatgpt_exit_host_refused", null);
    return forwardChatGptRequest(handOver, {
      fetch: fetchWithChatGptExitMark,
      colo: "E2E",
    });
  }
}

function fetchWithChatGptExitMark(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const marked = new Request(input, init);
  marked.headers.set(CHATGPT_EXIT_EGRESS_HEADER, "1");
  return fetch(marked);
}
