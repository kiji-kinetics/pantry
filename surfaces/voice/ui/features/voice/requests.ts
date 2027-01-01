import {
  parseVoiceConfirmation,
  parseVoiceConfirmationCheck,
  type VoiceConfirmation,
  type VoiceConfirmationCheck,
  type VoiceConfirmationTarget,
  type VoiceHeard,
} from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  controlAnswer,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import type { Language } from "@kiji-kinetics/std/language";

export async function readPhrase(
  organisationId: string,
  request: Readonly<{
    conversationId: string;
    target: VoiceConfirmationTarget;
    language: Language;
  }>,
): Promise<VoiceConfirmation | null> {
  if (readCookie("pantry_csrf") === null) return null;
  try {
    return parseVoiceConfirmation(
      await controlWrite(
        controlPath(organisationId, "voice/confirmations"),
        "POST",
        request,
      ),
    );
  } catch (error) {
    if (error instanceof ControlApiError && error.status !== null) return null;
    throw error;
  }
}

export async function checkPhrase(
  organisationId: string,
  request: Readonly<{ conversationId: string; transcript: string }>,
  heard: VoiceHeard,
): Promise<VoiceConfirmationCheck | null> {
  const { body } = await controlAnswer(
    controlWrite(
      controlPath(organisationId, "voice/confirmations/check"),
      "POST",
      {
        ...request,
        transcriptionPath: heard.path,
        transcriptionEngine: heard.engine,
      },
    ),
  );
  return parseVoiceConfirmationCheck(body);
}
