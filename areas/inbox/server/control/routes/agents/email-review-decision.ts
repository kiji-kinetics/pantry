import type {
  PendingDecisionCall,
  PendingDecisionProof,
} from "@kiji-kinetics/control/worker/decide-pending-decision";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Variant } from "@kiji-kinetics/type-utils";
import { handleEmailOperational } from "./email-operational";
import { handleEmailReply } from "./email-reply";

export function decideEmailReview(
  env: Env,
  { request, organisationIdRaw }: PendingDecisionProof,
  call: Variant<PendingDecisionCall, "email_review">,
): Promise<Response> {
  const action = call.answer === "allow" ? "approve" : "reject";
  return call.message === "gmail_reply"
    ? handleEmailReply(request, env, organisationIdRaw, call.id, action)
    : handleEmailOperational(request, env, organisationIdRaw, call.id, action);
}
