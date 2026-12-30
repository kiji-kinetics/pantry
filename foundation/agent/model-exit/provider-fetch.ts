export type ModelExitBinding = {
  readonly MODEL_EXIT: Fetcher;
  readonly CHATGPT_EXIT: Fetcher;
};

export function modelProviderFetch(bindings: ModelExitBinding): typeof fetch {
  return fetchThroughModelExit.bind(null, bindings);
}

function fetchThroughModelExit(
  bindings: ModelExitBinding,
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const exit =
    requestHostname(input) === "chatgpt.com"
      ? bindings.CHATGPT_EXIT
      : bindings.MODEL_EXIT;
  return exit.fetch(input, init);
}

function requestHostname(input: RequestInfo | URL): string {
  if (input instanceof URL) return input.hostname;
  return new URL(typeof input === "string" ? input : input.url).hostname;
}
