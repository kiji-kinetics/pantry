import {
  controlRead,
  controlMutation,
} from "@kiji-kinetics/control/portal/control-client";
import type { MailboxSetupTransport } from "@kiji-kinetics/area-inbox/ui/features/mail-setup/run";

export const MAILBOX_SETUP_TRANSPORT: MailboxSetupTransport = {
  read: controlRead,
  mutate: controlMutation,
};
