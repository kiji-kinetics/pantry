import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { parseEnv } from "node:util";
import { requirePublicOrigin } from "../foundation/kernel/public-origin.ts";
import { CODE_MODE_SANDBOX_INTERRUPT_BUDGET } from "../foundation/agent/code-mode-sandbox/limits.ts";

const root = resolve(import.meta.dirname, "..");
const require = createRequire(resolve(root, "workers/platform/package.json"));
const { unstable_readConfig } = require("wrangler");

export const WORKER_NAMES = {
  platform: { local: "pantry", production: "pantry" },
  commerce: { local: "pantry-commerce", production: "pantry-commerce" },
  ledger: { local: "pantry-ledger", production: "pantry-ledger" },
  "slack-ingress": { production: "pantry-slack-ingress" },
  "code-mode-sandbox": {
    local: "pantry-code-sandbox-local",
    production: "pantry-code-sandbox",
  },
  "model-exit": {
    local: "pantry-model-exit-local",
    production: "pantry-model-exit",
  },
  "chatgpt-exit": {
    local: "pantry-chatgpt-exit-local",
    production: "pantry-chatgpt-exit",
  },
  "vault-onepassword": {
    local: "pantry-vault-onepassword-local",
    production: "pantry-vault-onepassword",
  },
  docs: { production: "pantry-docs" },
  shop: { production: "kiji-shop" },
};

export const WORKER_DOMAINS = {
  pantry: ["pantry.kiji.sh"],
  "pantry-commerce": ["commerce.pantry.kiji.sh", "checkout.kiji.sh"],
  "pantry-slack-ingress": ["slack.pantry.kiji.sh"],
  "pantry-docs": ["docs.kiji.sh", "docs.pantry.kiji.sh"],
  "kiji-shop": ["shop.kiji.sh", "menu.kiji.sh"],
};

export const PRODUCTION_ACCOUNT_ID = "b381df26ac06e153a7aea0ea5189a23b";

export function releaseZoneProblems(domains = WORKER_DOMAINS) {
  const zones = new Set(
    Object.values(domains)
      .flat()
      .map((domain) => domain.split(".").slice(-2).join(".")),
  );
  return zones.size <= 1
    ? []
    : [`hosts in two zones: ${[...zones].join(", ")}`];
}

const PRODUCTION_WORKER_NAMES = new Set(
  Object.values(WORKER_NAMES).map((names) => names.production),
);

export function releaseTargetProblems(config) {
  const problems = [];
  if (!PRODUCTION_WORKER_NAMES.has(config.name))
    problems.push(`the Worker name ${config.name} is not a Pantry Worker`);
  if (config.workers_dev !== false) problems.push("a workers.dev address");
  if (config.preview_urls !== false) problems.push("preview addresses");
  const routes = (config.routes ?? []).map(routeTarget);
  const expected = (WORKER_DOMAINS[config.name] ?? []).map(
    (domain) => `${domain} (custom domain)`,
  );
  if (!sameValue(routes, expected))
    problems.push(
      `routes other than ${expected.length === 0 ? "none" : expected.join(", ")}`,
    );
  return problems;
}

export function releaseAccountProblems(
  config,
  productionAccountId = PRODUCTION_ACCOUNT_ID,
) {
  if (productionAccountId === null)
    return ["the production Cloudflare account is not set (Plan 99 step 3)"];
  return config.account_id === productionAccountId
    ? []
    : ["an account other than the production Cloudflare account"];
}

export function requireReleaseTarget(config) {
  const problems = [
    ...releaseTargetProblems(config),
    ...releaseZoneProblems(),
    ...releaseAccountProblems(config),
  ];
  if (problems.length > 0)
    throw new Error(
      `${config.name}: the release guard refuses this deployment: ${problems.join("; ")}`,
    );
}

function routeTarget(route) {
  if (typeof route === "string") return route;
  if (route.custom_domain === true) return `${route.pattern} (custom domain)`;
  return typeof route.zone_name === "string"
    ? `${route.pattern} (zone ${route.zone_name})`
    : route.pattern;
}

export function readWranglerProfile(path, environment) {
  return unstable_readConfig({
    config: path,
    ...(environment === undefined ? {} : { env: environment }),
  });
}

export function workerDirectory(service) {
  if (service === "platform") return resolve(root, "workers/platform");
  if (service === "commerce") return resolve(root, "services/commerce");
  if (service === "ledger") return resolve(root, "services/ledger");
  throw new Error("Unknown Worker service");
}

export function readWorkerEnvironment(service, environment) {
  const directory = workerDirectory(service);
  if (environment !== "local" && environment !== "production") {
    throw new Error("Select local or production");
  }
  const config = unstable_readConfig({
    config: resolve(directory, "wrangler.jsonc"),
    env: environment,
  });
  if (
    config.name !== WORKER_NAMES[service][environment] ||
    config.vars.PANTRY_DEPLOYMENT_PROFILE !== environment
  ) {
    throw new Error(
      `${service}: resolved Worker name or profile does not match ${environment}`,
    );
  }
  return config;
}

const SLACK_INGRESS_CONFIG = "workers/platform/wrangler.slack-ingress.jsonc";
const SLACK_INGRESS_VARS = [
  "PANTRY_DEPLOYMENT_PROFILE",
  "PANTRY_ORGANISATION_PLACEMENT_PROFILE",
  "PANTRY_VAULT_ACTIVE_KEY_VERSION",
  "SLACK_APP_ID",
];

export function readSlackIngressEnvironment(environment) {
  if (environment !== "production")
    throw new Error("The Slack ingress Worker has a production profile only");
  const platform = readWorkerEnvironment("platform", environment);
  const ingress = unstable_readConfig({
    config: resolve(root, SLACK_INGRESS_CONFIG),
    env: environment,
  });
  const differences = slackIngressProfileDifferences(platform, ingress);
  if (differences.length > 0)
    throw new Error(
      `slack-ingress: the profile differs from the platform profile: ${differences.join("; ")}`,
    );
  return ingress;
}

function slackIngressProfileDifferences(platform, ingress) {
  const differences = [];
  if (ingress.name !== WORKER_NAMES["slack-ingress"].production)
    differences.push("Worker name");
  for (const key of ["compatibility_date", "compatibility_flags"]) {
    if (!sameValue(ingress[key], platform[key])) differences.push(key);
  }
  if (!sameValue(Object.keys(ingress.vars).sort(), SLACK_INGRESS_VARS))
    differences.push("variable names");
  for (const key of SLACK_INGRESS_VARS) {
    if (ingress.vars[key] !== platform.vars[key])
      differences.push(`variable ${key}`);
  }
  if (
    !sameValue(
      ingress.d1_databases.map(databaseTarget).sort(),
      platform.d1_databases.map(databaseTarget).sort(),
    )
  )
    differences.push("D1 databases");
  if (
    !sameValue(
      ingress.secrets_store_secrets.map(storeSecretTarget).sort(),
      platform.secrets_store_secrets
        .filter(isVaultRoot)
        .map(storeSecretTarget)
        .sort(),
    )
  )
    differences.push("vault roots");
  const connector = platform.durable_objects.bindings.find(isConnectorBinding);
  if (
    connector === undefined ||
    !sameValue(ingress.durable_objects.bindings, [
      { ...connector, script_name: platform.name },
    ])
  )
    differences.push("Connector class");
  if (
    !sameValue(ingress.services, [
      { binding: "PLATFORM", service: platform.name },
    ])
  )
    differences.push("platform service");
  return differences;
}

const CODE_MODE_SANDBOX_CONFIG =
  "workers/platform/wrangler.code-mode-sandbox.jsonc";
const SLOWEST_INTERRUPT_POLLS_PER_SECOND = 2_500;

export function readCodeModeSandboxEnvironment(environment) {
  const platform = readWorkerEnvironment("platform", environment);
  const sandbox = unstable_readConfig({
    config: resolve(root, CODE_MODE_SANDBOX_CONFIG),
    env: environment,
  });
  const differences = codeModeSandboxProfileDifferences(
    platform,
    sandbox,
    WORKER_NAMES["code-mode-sandbox"][environment],
  );
  if (differences.length > 0)
    throw new Error(
      `code-mode-sandbox: the profile is invalid: ${differences.join("; ")}`,
    );
  return sandbox;
}

function codeModeSandboxProfileDifferences(platform, sandbox, name) {
  const differences = [];
  if (sandbox.name !== name) differences.push("Worker name");
  const sandboxClass = { name: "SANDBOX", class_name: "CodeModeSandbox" };
  if (!sameValue(sandbox.durable_objects.bindings, [sandboxClass]))
    differences.push("sandbox class");
  if (
    !sameValue(
      platform.durable_objects.bindings.find(isCodeModeSandboxBinding),
      {
        name: "CODE_MODE_SANDBOX",
        class_name: "CodeModeSandbox",
        script_name: name,
      },
    )
  )
    differences.push("platform binding of the sandbox class");
  const held = CODE_MODE_SANDBOX_FORBIDDEN_BINDINGS.filter(
    holdsBinding.bind(null, sandbox),
  );
  if (held.length > 0)
    differences.push(`forbidden bindings (${held.join(", ")})`);
  if (sandbox.workers_dev !== false || (sandbox.routes ?? []).length > 0)
    differences.push("public route");
  const requiredCpuMs =
    (CODE_MODE_SANDBOX_INTERRUPT_BUDGET / SLOWEST_INTERRUPT_POLLS_PER_SECOND) *
    1_000;
  const cpuMs = sandbox.limits?.cpu_ms;
  if (typeof cpuMs !== "number" || cpuMs < requiredCpuMs)
    differences.push(
      `CPU limit below ${requiredCpuMs} ms for the interrupt budget`,
    );
  return differences;
}

const CODE_MODE_SANDBOX_FORBIDDEN_BINDINGS = [
  "vars",
  "d1_databases",
  "kv_namespaces",
  "r2_buckets",
  "services",
  "secrets_store_secrets",
  "analytics_engine_datasets",
  "hyperdrive",
  "vectorize",
  "worker_loaders",
  "dispatch_namespaces",
  "mtls_certificates",
  "send_email",
  "pipelines",
  "workflows",
  "containers",
];

const MODEL_EXIT_CONFIG = "workers/platform/wrangler.model-exit.jsonc";
const MODEL_EXIT_PLACEMENT = { region: "aws:ap-northeast-1" };

export function readModelExitEnvironment(environment) {
  const platform = readWorkerEnvironment("platform", environment);
  const exit = unstable_readConfig({
    config: resolve(root, MODEL_EXIT_CONFIG),
    env: environment,
  });
  const differences = modelExitProfileDifferences(
    platform,
    exit,
    environment,
    WORKER_NAMES["model-exit"][environment],
  );
  if (differences.length > 0)
    throw new Error(
      `model-exit: the profile is invalid: ${differences.join("; ")}`,
    );
  return exit;
}

function modelExitProfileDifferences(platform, exit, environment, name) {
  const differences = [];
  if (exit.name !== name) differences.push("Worker name");
  if (
    !sameValue(platform.services.find(isModelExitBinding), {
      binding: "MODEL_EXIT",
      service: name,
    })
  )
    differences.push("platform binding of the exit Worker");
  if (!sameValue(definedFields(exit.placement), MODEL_EXIT_PLACEMENT))
    differences.push(`placement other than ${MODEL_EXIT_PLACEMENT.region}`);
  if (!sameValue(exit.vars, { PANTRY_DEPLOYMENT_PROFILE: environment }))
    differences.push("variables other than PANTRY_DEPLOYMENT_PROFILE");
  const held = [
    ...CODE_MODE_SANDBOX_FORBIDDEN_BINDINGS.filter(isNotVars),
    "durable_objects",
  ].filter(holdsModelExitBinding.bind(null, exit));
  if (held.length > 0)
    differences.push(`forbidden bindings (${held.join(", ")})`);
  if (exit.workers_dev !== false || (exit.routes ?? []).length > 0)
    differences.push("public route");
  if (exit.observability?.logs?.invocation_logs !== false)
    differences.push("invocation logs on");
  return differences;
}

const VAULT_ONEPASSWORD_CONFIG =
  "workers/platform/wrangler.vault-onepassword.jsonc";

export function readVaultOnePasswordEnvironment(environment) {
  const platform = readWorkerEnvironment("platform", environment);
  const store = unstable_readConfig({
    config: resolve(root, VAULT_ONEPASSWORD_CONFIG),
    env: environment,
  });
  const name = WORKER_NAMES["vault-onepassword"][environment];
  const differences = [];
  if (store.name !== name) differences.push("Worker name");
  if (
    !sameValue(
      platform.services.find(
        (binding) => binding.binding === "VAULT_ONEPASSWORD",
      ),
      { binding: "VAULT_ONEPASSWORD", service: name },
    )
  )
    differences.push("platform binding of the 1Password store Worker");
  if (!sameValue(definedFields(store.placement), MODEL_EXIT_PLACEMENT))
    differences.push(`placement other than ${MODEL_EXIT_PLACEMENT.region}`);
  if (!sameValue(store.vars, { PANTRY_DEPLOYMENT_PROFILE: environment }))
    differences.push("variables other than PANTRY_DEPLOYMENT_PROFILE");
  const held = [
    ...CODE_MODE_SANDBOX_FORBIDDEN_BINDINGS.filter(isNotVars),
    "durable_objects",
  ].filter(holdsModelExitBinding.bind(null, store));
  if (held.length > 0)
    differences.push(`forbidden bindings (${held.join(", ")})`);
  if (store.workers_dev !== false || (store.routes ?? []).length > 0)
    differences.push("public route");
  if (store.observability?.logs?.invocation_logs !== false)
    differences.push("invocation logs on");
  if (differences.length > 0)
    throw new Error(
      `vault-onepassword: the profile is invalid: ${differences.join("; ")}`,
    );
  return store;
}

const CHATGPT_EXIT_CONFIG = "workers/platform/wrangler.chatgpt-exit.jsonc";

export function readChatGptExitEnvironment(environment) {
  const platform = readWorkerEnvironment("platform", environment);
  const exit = unstable_readConfig({
    config: resolve(root, CHATGPT_EXIT_CONFIG),
    env: environment,
  });
  const name = WORKER_NAMES["chatgpt-exit"][environment];
  const differences = [];
  if (exit.name !== name) differences.push("Worker name");
  if (
    !sameValue(platform.services.find(isChatGptExitBinding), {
      binding: "CHATGPT_EXIT",
      service: name,
    })
  )
    differences.push("platform binding of the ChatGPT exit Worker");
  if (!sameValue(definedFields(exit.placement), MODEL_EXIT_PLACEMENT))
    differences.push(`placement other than ${MODEL_EXIT_PLACEMENT.region}`);
  if (!sameValue(exit.vars, { PANTRY_DEPLOYMENT_PROFILE: environment }))
    differences.push("variables other than PANTRY_DEPLOYMENT_PROFILE");
  const actors = (exit.durable_objects?.bindings ?? []).map(actorBinding);
  if (
    !sameValue(actors, [
      { name: "CHATGPT_EXIT_CONTAINER", class_name: "ChatGptExitContainer" },
    ])
  )
    differences.push("Actor bindings other than CHATGPT_EXIT_CONTAINER");
  const containers = (exit.containers ?? []).map(containerShape);
  if (
    !sameValue(containers, [
      {
        class_name: "ChatGptExitContainer",
        instance_type: "lite",
        max_instances: 1,
        regions: ["APAC"],
      },
    ])
  )
    differences.push("container other than one lite instance in APAC");
  const held = CODE_MODE_SANDBOX_FORBIDDEN_BINDINGS.filter(
    isNotVarsOrContainers,
  ).filter(holdsBinding.bind(null, exit));
  if (held.length > 0)
    differences.push(`forbidden bindings (${held.join(", ")})`);
  if (exit.workers_dev !== false || (exit.routes ?? []).length > 0)
    differences.push("public route");
  if (exit.observability?.logs?.invocation_logs !== false)
    differences.push("invocation logs on");
  if (differences.length > 0)
    throw new Error(
      `chatgpt-exit: the profile is invalid: ${differences.join("; ")}`,
    );
  return exit;
}

function isChatGptExitBinding(binding) {
  return binding.binding === "CHATGPT_EXIT";
}

function actorBinding(binding) {
  return { name: binding.name, class_name: binding.class_name };
}

function containerShape(container) {
  return {
    class_name: container.class_name,
    instance_type: container.instance_type,
    max_instances: container.max_instances,
    regions: container.constraints?.regions,
  };
}

function isNotVarsOrContainers(key) {
  return key !== "vars" && key !== "containers";
}

function holdsModelExitBinding(config, key) {
  return key === "durable_objects"
    ? (config.durable_objects?.bindings ?? []).length > 0
    : holdsBinding(config, key);
}

function isNotVars(key) {
  return key !== "vars";
}

function isModelExitBinding(binding) {
  return binding.binding === "MODEL_EXIT";
}

function definedFields(value) {
  return Object.fromEntries(
    Object.entries(value ?? {}).filter(([, field]) => field !== undefined),
  );
}

function holdsBinding(config, key) {
  const value = config[key];
  if (value === undefined || value === null) return false;
  return Array.isArray(value)
    ? value.length > 0
    : Object.keys(value).length > 0;
}

function isCodeModeSandboxBinding(binding) {
  return binding.name === "CODE_MODE_SANDBOX";
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function databaseTarget(database) {
  return `${database.binding}=${database.database_name}/${database.database_id}`;
}

function storeSecretTarget(secret) {
  return `${secret.binding}=${secret.store_id}/${secret.secret_name}`;
}

function isVaultRoot(secret) {
  return secret.binding.startsWith("VAULT_ROOT_");
}

function isConnectorBinding(binding) {
  return binding.name === "CONNECTOR";
}

const CONTAINERS_ROLLOUT_MODES = new Set(["immediate", "gradual", "none"]);

export function workerDeployArguments(environment, { containersRollout } = {}) {
  const args = [
    "deploy",
    "--env",
    environment,
    "--experimental-provision=false",
  ];
  if (containersRollout !== undefined) {
    if (!CONTAINERS_ROLLOUT_MODES.has(containersRollout)) {
      throw new Error(
        `Invalid containers rollout mode: ${containersRollout}; select immediate, gradual or none`,
      );
    }
    args.push("--containers-rollout", containersRollout);
  }
  return args;
}

export function validateContainersRolloutOption(operation, config, extra) {
  for (let index = 0; index < extra.length; index += 1) {
    const argument = extra[index];
    if (!/^--containers-rollout(=|$)/u.test(argument)) continue;
    if (operation !== "deploy") {
      throw new Error("Containers rollout is a deployment option");
    }
    if ((config.containers ?? []).length === 0) {
      throw new Error(
        `${config.name}: containers rollout requires a Worker profile with containers`,
      );
    }
    const mode = argument.includes("=")
      ? argument.slice(argument.indexOf("=") + 1)
      : extra[index + 1];
    if (!CONTAINERS_ROLLOUT_MODES.has(mode)) {
      throw new Error(
        `Invalid containers rollout mode: ${mode ?? "(missing)"}; select immediate, gradual or none`,
      );
    }
    if (!argument.includes("=")) index += 1;
  }
}

export function isResourceCreationOption(argument) {
  return /^--(no-)?(experimental|x)-(provision|auto-create)(=|$)/u.test(
    argument,
  );
}

export function requireLocalWorkerSecrets(service, config) {
  const path = resolve(dirname(config.configPath), ".dev.vars.local");
  if (!existsSync(path))
    throw new Error(
      `${service}: required .dev.vars.local is missing; run pnpm local:init`,
    );
  const secrets = parseEnv(readFileSync(path, "utf8"));
  for (const key of Object.keys(secrets)) {
    if (key in config.vars)
      throw new Error(
        `${service}: ${key} belongs in env.local.vars, not .dev.vars.local`,
      );
  }
  const required =
    service === "platform"
      ? [
          "SESSION_TOKEN_SECRET",
          "SLACK_OAUTH_STATE_SECRET",
          "COMMERCE_SERVICE_TOKEN",
        ]
      : config.secrets.required;
  for (const key of required) {
    if (!secrets[key]?.trim())
      throw new Error(
        `${service}: missing local secret ${key}; run pnpm local:init`,
      );
  }
  return secrets;
}

export function validateWorkerOrigins(service, environment, config) {
  for (const key of [
    "PANTRY_PUBLIC_ORIGIN",
    "PANTRY_OAUTH_CALLBACK_ORIGIN",
    "PANTRY_PROVIDER_INGRESS_ORIGIN",
    "COMMERCE_BASE_URL",
  ]) {
    const value = config.vars[key];
    if (value === undefined) continue;
    let url;
    try {
      url = new URL(requirePublicOrigin(value));
    } catch {
      throw new Error(`${service}: invalid ${key} for ${environment}`);
    }
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (environment !== "local" && loopback) {
      throw new Error(`${service}: invalid ${key} for ${environment}`);
    }
  }
}

export function wranglerEnvironment(
  environment,
  {
    baseEnv = process.env,
    kijiEnvPath = resolve(root, ".env.local.kiji"),
  } = {},
) {
  const env = { ...baseEnv, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false" };
  if (environment !== "production") return env;
  if (env.CLOUDFLARE_API_TOKEN?.trim()) return env;
  if (!existsSync(kijiEnvPath)) return env;
  const kiji = parseEnv(readFileSync(kijiEnvPath, "utf8"));
  const token = kiji.CLOUDFLARE_API_TOKEN?.trim();
  if (!token) return env;
  const accountId = kiji.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (accountId && accountId !== PRODUCTION_ACCOUNT_ID) {
    throw new Error(
      `.env.local.kiji CLOUDFLARE_ACCOUNT_ID (${accountId}) does not match production account ${PRODUCTION_ACCOUNT_ID}`,
    );
  }
  env.CLOUDFLARE_API_TOKEN = token;
  env.CLOUDFLARE_ACCOUNT_ID = PRODUCTION_ACCOUNT_ID;
  return env;
}
