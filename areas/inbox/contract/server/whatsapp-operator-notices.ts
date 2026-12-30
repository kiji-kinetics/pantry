import type { SqlStorage } from "@cloudflare/workers-types";
import type { Env } from "@kiji-kinetics/kernel/env";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { IngressLimitPauseReason } from "./ingress-limits";

export type WhatsAppPauseReason =
  | IngressLimitPauseReason
  | {
      readonly kind: "unsupported_message_type";
      readonly providerMessageId: string;
      readonly messageType: string;
    }
  | {
      readonly kind: "service_window_expired";
      readonly caseId: string;
      readonly expiredAt: number;
    }
  | {
      readonly kind: "turn_attempts_exhausted";
      readonly caseId: string;
      readonly attempts: number;
    }
  | {
      readonly kind: "send_indeterminate";
      readonly proposalId: string;
      readonly caseId: string;
    };

export type WhatsAppOperatorNotice = Readonly<{
  reason: WhatsAppPauseReason;
  policyVersion: number;
  deliveredAt: number | null;
}>;

type WhatsAppOperatorNoticeOutcome =
  | { readonly kind: "delivered"; readonly channelId: string }
  | { readonly kind: "suppressed"; readonly reason: "already_notified" }
  | { readonly kind: "undeliverable"; readonly reason: string };

type WhatsAppOperatorNoticeDelivery = Readonly<{
  env: Env;
  sql: SqlStorage;
  scope: OrganisationExecutionScope;
  displayPhoneNumber: string;
  noticeKey: string;
  now: number;
  fetcher: typeof fetch;
}>;

export type WhatsAppOperatorNotices = Readonly<{
  deliver: (
    input: WhatsAppOperatorNoticeDelivery,
  ) => Promise<
    Result<WhatsAppOperatorNoticeOutcome, { readonly code: string }>
  >;
}>;

export const whatsAppOperatorNotices = definePort<WhatsAppOperatorNotices>(
  "whatsapp_operator_notices",
);

export type WhatsAppOperatorNoticeRecords = Readonly<{
  read(sql: SqlStorage, noticeKey: string): WhatsAppOperatorNotice | null;
  markDelivered(sql: SqlStorage, noticeKey: string, now: number): void;
}>;

export const whatsAppOperatorNoticeRecords =
  definePort<WhatsAppOperatorNoticeRecords>("whatsapp_operator_notice_records");
