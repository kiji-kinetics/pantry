import type { D1Migration } from "@cloudflare/vitest-plugin";

import type { Env as PantryEnv } from "@kiji-kinetics/kernel/env";

declare global {
  namespace Cloudflare {
    interface Env extends PantryEnv {
      TEST_MIGRATIONS: D1Migration[];
      TEST_REGIONAL_MIGRATIONS: D1Migration[];
      /** The cron triggers of the production Worker. */
      TEST_PRODUCTION_CRONS: string[];
      /** The questions of a smaller run of `chat-page-questions-live`. */
      TEST_PAGE_QUESTIONS: string;
      /** The requests of a smaller run of `chat-change-requests-live`. */
      TEST_CHANGE_REQUESTS: string;
      TEST_LIVE_BUDGET_USD: string;
      /** How many days `chat-weekend-goal-live` runs. */
      TEST_WEEKEND_RUNS: string;
      VAULT_ROOT_V1: SecretsStoreSecret;
      VAULT_ROOT_V2: SecretsStoreSecret;
      /** `tests/shop-gateway-adapters.ts`: the real gateway's device adapters. */
      SHOP_GATEWAY_ADAPTERS: Fetcher;
      /** The job Actors of the Kitchen simulation (Plan 107, Phase 4). */
      SIMULATION_JOB: DurableObjectNamespace;
      /** `tests/simulation-container-adapters.ts`: the real job server. */
      SIMULATION_CONTAINER_ADAPTERS: Fetcher;
      /** `tests/browser-run-adapter.ts`: a local Chrome for Browser Run. */
      BROWSER_RUN_ADAPTER: Fetcher;
      JOURNEY_ARTIFACTS: Fetcher;
      /** `tests/module-pack.ts`: the modules that an earlier file received. */
      MODULE_PACK: Fetcher;
    }

    interface GlobalProps {
      mainModule: typeof import("./runtime-worker");
      durableNamespaces:
        "CaseDO" | "ConnectorDO" | "SessionDO" | "OrganisationDO";
    }
  }
}

export {};
