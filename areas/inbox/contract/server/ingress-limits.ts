export type IngressLimitPauseReason =
  | {
      readonly kind: "active_case_limit";
      readonly observed: number;
      readonly limit: number;
    }
  | {
      readonly kind: "hourly_message_limit";
      readonly observed: number;
      readonly limit: number;
      readonly windowEndsAt: number;
    }
  | {
      readonly kind: "daily_token_budget";
      readonly reserved: number;
      readonly consumed: number;
      readonly limit: number;
      readonly windowEndsAt: number;
    }
  | {
      readonly kind: "message_too_large";
      readonly providerMessageId: string;
      readonly observedBytes: number;
      readonly limitBytes: number;
    };
