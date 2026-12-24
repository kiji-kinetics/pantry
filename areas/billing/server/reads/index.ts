import { aiBalanceRead } from "./ai-balance";
import { aiUseRead } from "./ai-use";

/** The reads of Settings › Billing (FND-12), in the order of the tool list. */
export const BILLING_READS = [aiUseRead, aiBalanceRead] as const;
