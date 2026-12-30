import { digestCanonical } from "./digest";
import { nativeChatAudienceMatchesAuthority } from "./native-audience";
import {
  audiencesForAdmission,
  labelAllowsRecipient,
  policyAllowsAudiences,
  policyLevel,
  type FlowLabel,
} from "./labels";
import type {
  ContextAdmissionDecision,
  ContextAdmissionSubject,
  FlowAudience,
  FlowRecipient,
} from "./types";

export async function decideContextAdmission(
  input: Readonly<{
    readonly subject: ContextAdmissionSubject;
    readonly inputLabel: FlowLabel;
  }>,
): Promise<ContextAdmissionDecision> {
  const authority = input.subject.requestAuthority;
  const answerCanWait =
    authority.kind === "direct_conversation" ||
    authority.kind === "shared_conversation" ||
    authority.kind === "workflow";
  return admission(
    input,
    answerCanWait ||
      labelOpenToAudiences(input.inputLabel, subjectAudiences(input.subject)),
  );
}

export async function decideAutomaticContextAdmission(
  input: Readonly<{
    subject: ContextAdmissionSubject;
    inputLabel: FlowLabel;
    recipient: FlowRecipient | null;
  }>,
): Promise<ContextAdmissionDecision> {
  return admission(
    input,
    labelOpenToAudiences(input.inputLabel, subjectAudiences(input.subject)) &&
      labelAllowsRecipient(input.inputLabel, input.recipient),
  );
}

function subjectAudiences(
  subject: ContextAdmissionSubject,
): readonly FlowAudience[] | null {
  if (subject.kind === "authority_derived")
    return audiencesForAdmission(subject.requestAuthority, subject.caseId);
  return nativeChatAudienceMatchesAuthority(
    subject.audience,
    subject.requestAuthority,
  )
    ? subject.audience.readers
    : null;
}

function labelOpenToAudiences(
  label: FlowLabel,
  audiences: readonly FlowAudience[] | null,
): boolean {
  if (audiences === null) return false;
  return label.policies.every(
    (policy) =>
      policy.owner.kind === "recipient_constraint" ||
      policyAllowsAudiences(policy, audiences) ||
      policyLevel(policy) !== "private",
  );
}

async function admission(
  input: Readonly<{
    subject: ContextAdmissionSubject;
    inputLabel: FlowLabel;
  }>,
  admitted: boolean,
): Promise<ContextAdmissionDecision> {
  const authorityDigest = await digestCanonical(input.subject.requestAuthority);
  return admitted
    ? {
        kind: "admit",
        inputLabelDigest: input.inputLabel.digest,
        authorityDigest,
      }
    : {
        kind: "deny",
        inputLabelDigest: input.inputLabel.digest,
        authorityDigest,
        reason: "audience_not_permitted",
      };
}
