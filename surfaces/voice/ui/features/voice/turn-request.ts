import {
  parseVoiceTurnAnswer,
  type VoiceTurnAnswer,
  type VoiceTurnRequest,
} from "@kiji-kinetics/control-api/speech/voice-turn";
import { controlMutation } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

export async function sendVoiceTurn(
  organisationId: string,
  request: VoiceTurnRequest,
): Promise<VoiceTurnAnswer> {
  const answer = parseVoiceTurnAnswer(
    await controlMutation(
      controlPath(organisationId, "voice/turns"),
      "POST",
      request,
      undefined,
      { kind: "prepared", idempotencyKey: `spoken-${crypto.randomUUID()}` },
    ),
  );
  if (answer === null) throw new Error("The voice answer is not valid.");
  return answer;
}
