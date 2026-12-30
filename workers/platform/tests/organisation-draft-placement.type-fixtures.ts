import type { CollaborationMutationAuthority } from "@kiji-kinetics/collaboration/worker/collaboration-room";
import type { ProductDescriptionDraftRooms } from "@kiji-kinetics/area-commerce/server/actors/product-description-draft";
import type { EmailDraftRooms } from "@kiji-kinetics/area-inbox/server/actors/email-draft";

declare const authority: CollaborationMutationAuthority;
const { scope, ...unscopedAuthority } = authority;
void scope;
// @ts-expect-error A collaboration mutation must retain its admitted placement.
const invalidAuthority: CollaborationMutationAuthority = unscopedAuthority;
void invalidAuthority;
declare const product: ProductDescriptionDraftRooms;
declare const productOrganisation: Parameters<
  ProductDescriptionDraftRooms["change"]
>[0];
declare const productChange: Parameters<
  ProductDescriptionDraftRooms["change"]
>[1];
// @ts-expect-error Product changes require the same admitted scope.
void product.change(productOrganisation, productChange);
declare const email: EmailDraftRooms;
declare const emailOrganisation: Parameters<EmailDraftRooms["change"]>[0];
declare const emailChange: Parameters<EmailDraftRooms["change"]>[1];
// @ts-expect-error Email changes require the same admitted scope.
void email.change(emailOrganisation, emailChange);

const { origin, ...originlessAuthority } = authority;
void origin;
// @ts-expect-error A queued mutation must retain its originating session.
const invalidOriginlessAuthority: CollaborationMutationAuthority =
  originlessAuthority;
void invalidOriginlessAuthority;
const { key: productKey, ...keylessProductChange } = productChange;
void productKey;
// @ts-expect-error A product change names the key of its call, for its record.
void product.change(productOrganisation, keylessProductChange, scope);
const { key: emailKey, ...keylessEmailChange } = emailChange;
void emailKey;
// @ts-expect-error An email change names the key of its call, for its record.
void email.change(emailOrganisation, keylessEmailChange, scope);

declare const controlSessionId: import("@kiji-kinetics/kernel/ids").ControlSessionId;
declare const agentExecution: import("@kiji-kinetics/conversation/chat/turn-access").SessionTurnExecution;
const invalidHumanOrigin: CollaborationMutationAuthority = {
  ...authority,
  // @ts-expect-error Human origin cannot carry an agent execution identity.
  origin: {
    kind: "control_session",
    controlSessionId,
    execution: agentExecution,
  },
};
void invalidHumanOrigin;
