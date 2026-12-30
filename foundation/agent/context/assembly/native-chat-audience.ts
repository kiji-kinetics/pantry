import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationAccess } from "@kiji-kinetics/tenancy/organisation-access/access";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { FlowLabel } from "@kiji-kinetics/authority/policy/information-flow/index";
import type { NativeChatAudience } from "@kiji-kinetics/authority/policy/information-flow/native-audience";

export type ResolveNativeChatAudience = (
  db: OrganisationDatabase,
  accountAccess: OrganisationAccess,
  authority: Variant<RequestAuthority, "control">,
  label: FlowLabel,
) => Promise<NativeChatAudience | null>;

export const nativeChatAudience = definePort<ResolveNativeChatAudience>(
  "native_chat_audience",
);
