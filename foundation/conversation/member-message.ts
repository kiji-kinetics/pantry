import type { Env } from "@kiji-kinetics/kernel/env";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Language } from "@kiji-kinetics/std/language";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

type MemberMessage = Readonly<{
  messageKey: string;
  members: readonly Readonly<{ userId: UserId; name: string }>[];
  direct: boolean;
  languageOf: UserId;
  text: (language: Language, names: string) => string;
}>;

type MemberMessageSent =
  | Readonly<{ kind: "sent"; channel: MemberMessageChannel }>
  | Readonly<{
      kind: "not_sent";
      reason: "no_channel" | "not_delivered";
    }>;

export type MemberMessageChannel = "direct_message" | "operations";

export type SendMemberMessage = (
  env: Env,
  scope: OrganisationExecutionScope,
  message: MemberMessage,
) => Promise<MemberMessageSent>;

export const memberMessages = definePort<SendMemberMessage>("member_messages");
