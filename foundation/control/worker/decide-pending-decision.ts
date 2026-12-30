import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";

export type PendingDecisionAnswer = "allow" | "refuse";

export type PendingDecisionCall = Readonly<
  | { kind: "held_output"; id: string; answer: PendingDecisionAnswer }
  | { kind: "permission_request"; id: string; answer: PendingDecisionAnswer }
  | {
      kind: "governed_action";
      surface: "commerce";
      id: string;
      answer: PendingDecisionAnswer;
    }
  | {
      kind: "email_review";
      message: "gmail_reply" | "operational_new_message";
      id: string;
      answer: PendingDecisionAnswer;
    }
  | { kind: "operation"; id: string; answer: PendingDecisionAnswer }
>;

export type PendingDecisionProof = Readonly<{
  request: Request;
  organisationIdRaw: string;
}>;

type CallOf<Kind extends PendingDecisionCall["kind"]> = Variant<
  PendingDecisionCall,
  Kind
>;

export type PendingDecisionDeciders = Readonly<{
  heldOutput(
    proof: PendingDecisionProof,
    call: CallOf<"held_output">,
  ): Promise<Response>;
  permissionRequest(
    proof: PendingDecisionProof,
    call: CallOf<"permission_request">,
  ): Promise<Response>;
  commerceAction(
    proof: PendingDecisionProof,
    call: CallOf<"governed_action">,
  ): Promise<Response>;
  emailReview(
    proof: PendingDecisionProof,
    call: CallOf<"email_review">,
  ): Promise<Response>;
  operation(
    proof: PendingDecisionProof,
    call: CallOf<"operation">,
  ): Promise<Response>;
}>;

export type DecidePendingDecision = (
  proof: PendingDecisionProof,
  call: PendingDecisionCall,
) => Promise<Response>;

export function decidePendingDecision(
  deciders: PendingDecisionDeciders,
  proof: PendingDecisionProof,
  call: PendingDecisionCall,
): Promise<Response> {
  switch (call.kind) {
    case "held_output":
      return deciders.heldOutput(proof, call);
    case "permission_request":
      return deciders.permissionRequest(proof, call);
    case "governed_action":
      return deciders.commerceAction(proof, call);
    case "email_review":
      return deciders.emailReview(proof, call);
    case "operation":
      return deciders.operation(proof, call);
    default:
      return assertNever(call);
  }
}
