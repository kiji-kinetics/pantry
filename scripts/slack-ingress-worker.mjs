import { readSlackIngressEnvironment } from "./worker-environment.mjs";
import { checkAndDeploy, requireSmallScript } from "./lib/side-worker.mjs";

const MAXIMUM_SCRIPT_BYTES = 256 * 1024;

const environment = "production";
const [operation, ...extra] = process.argv.slice(2);
if (operation !== "check" && operation !== "deploy")
  throw new Error("Select check or deploy");
if (extra.length > 0)
  throw new Error("Options are forbidden; edit the named Wrangler profile");

const config = readSlackIngressEnvironment(environment);
console.log(`${operation}: ${config.name} (${environment})`);

checkAndDeploy({
  operation,
  environment,
  profile: "wrangler.slack-ingress.jsonc",
  prefix: "pantry-slack-ingress-",
  check: requireSmallScript.bind(null, "slack-ingress", MAXIMUM_SCRIPT_BYTES),
});
