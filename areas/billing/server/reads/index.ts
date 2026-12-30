import { aiBalanceRead } from "./ai-balance";
import { aiUseRead } from "./ai-use";

export const BILLING_READS = [aiUseRead, aiBalanceRead] as const;
