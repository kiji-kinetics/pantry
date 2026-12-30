import { readChatGptExitEnvironment } from "./worker-environment.mjs";
import { checkAndDeploy, requireSmallScript } from "./lib/side-worker.mjs";

const MAXIMUM_SCRIPT_BYTES = 96 * 1024;

const [operation, environment = "production", ...extra] = process.argv.slice(2);
if (operation !== "check" && operation !== "deploy")
  throw new Error("Select check or deploy");
if (extra.length > 0)
  throw new Error("Options are forbidden; edit the named Wrangler profile");

const config = readChatGptExitEnvironment(environment);
console.log(`${operation}: ${config.name} (${environment})`);

checkAndDeploy({
  operation,
  environment,
  profile: "wrangler.chatgpt-exit.jsonc",
  prefix: "pantry-chatgpt-exit-",
  check: requireSmallScript.bind(null, "chatgpt-exit", MAXIMUM_SCRIPT_BYTES),
});
