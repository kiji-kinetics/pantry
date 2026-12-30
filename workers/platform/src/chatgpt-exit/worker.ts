import { Container } from "@cloudflare/containers";
import {
  containerRequest,
  exitRefusal,
} from "@kiji-kinetics/agent/chatgpt-exit/forward";

export class ChatGptExitContainer extends Container<ChatGptExitEnv> {
  defaultPort = 8080;
  requiredPorts = [8080];
  sleepAfter = "1h";
  enableInternet = true;
  pingEndpoint = "/health";
}

type ChatGptExitEnv = {
  readonly CHATGPT_EXIT_CONTAINER: DurableObjectNamespace<ChatGptExitContainer>;
  readonly PANTRY_DEPLOYMENT_PROFILE: string;
};

const CONTAINER_NAME = "chatgpt-exit";
const CONTAINER_LOCATION_HINT = "apac-ne" satisfies DurableObjectLocationHint;

export default {
  fetch: handOverChatGptRequest,
} satisfies ExportedHandler<ChatGptExitEnv>;

async function handOverChatGptRequest(
  request: Request,
  env: ChatGptExitEnv,
): Promise<Response> {
  const handOver = containerRequest(request);
  if (handOver === null)
    return exitRefusal(403, "chatgpt_exit_host_refused", null);
  return env.CHATGPT_EXIT_CONTAINER.getByName(CONTAINER_NAME, {
    locationHint: CONTAINER_LOCATION_HINT,
  }).fetch(handOver);
}
