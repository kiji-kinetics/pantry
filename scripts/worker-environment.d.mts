// Types of the release guard in worker-environment.mjs, for the TypeScript
// tests that read it.

/** A resolved Wrangler profile, as far as the release guard reads it. */
export type ReleaseTargetConfig = {
  readonly name?: string;
  readonly account_id?: string;
  readonly workers_dev?: boolean;
  readonly preview_urls?: boolean;
  readonly routes?: readonly unknown[];
};

export declare const WORKER_NAMES: Readonly<
  Record<string, Readonly<{ local?: string; production: string }>>
>;
export declare const WORKER_DOMAINS: Readonly<
  Record<string, readonly string[]>
>;
/** Null until Plan 99 step 3 writes the account id. */
export declare const PRODUCTION_ACCOUNT_ID: string | null;
export declare function releaseAccountProblems(
  config: Pick<ReleaseTargetConfig, "account_id">,
  productionAccountId?: string | null,
): string[];
export declare function releaseTargetProblems(
  config: ReleaseTargetConfig,
): string[];
export declare function releaseZoneProblems(
  domains?: Readonly<Record<string, readonly string[]>>,
): string[];
export declare function requireReleaseTarget(config: ReleaseTargetConfig): void;
