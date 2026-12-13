import type { Env } from "@kiji-kinetics/kernel/env";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Language } from "@kiji-kinetics/std/language";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

/**
 * One message from Sous Chef to members of the Organisation, outside a Case,
 * such as the question of Books for a missing receipt (Plan 110 phase 7). No
 * agent turn writes it: its text is fixed. A reply is an ordinary Sous Chef
 * turn. The Slack surface sends it, and the Worker registers the send
 * (`worker-ports.ts`).
 */
type MemberMessage = Readonly<{
  /** The key of the message: the same key sends one message. */
  messageKey: string;
  /** The members that the message is for, with the names that it shows. */
  members: readonly Readonly<{ userId: UserId; name: string }>[];
  /**
   * The one member gets the message in the app's direct message when they
   * have a Slack link. Else, and for several members, the message goes to
   * the operations channel and names them.
   */
  direct: boolean;
  /** The member whose language the text takes. */
  languageOf: UserId;
  /**
   * The text in a language. `names` names the members as the channel shows
   * them: a Slack mention for a member with a link, else the name.
   */
  text: (language: Language, names: string) => string;
}>;

/** Where the message went, or why it did not go. */
type MemberMessageSent =
  | Readonly<{ kind: "sent"; channel: MemberMessageChannel }>
  | Readonly<{
      kind: "not_sent";
      /**
       * `no_channel`: no member has a Slack link for a direct message, and the
       * Organisation has no operations channel. `not_delivered`: Slack did
       * not take the message now.
       */
      reason: "no_channel" | "not_delivered";
    }>;

export type MemberMessageChannel = "direct_message" | "operations";

export type SendMemberMessage = (
  env: Env,
  scope: OrganisationExecutionScope,
  message: MemberMessage,
) => Promise<MemberMessageSent>;

export const memberMessages = definePort<SendMemberMessage>("member_messages");
