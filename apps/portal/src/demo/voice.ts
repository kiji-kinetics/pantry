import type { VoiceMacList } from "@kiji-kinetics/control-api";
import { rememberVoiceControl } from "@kiji-kinetics/surface-voice/ui/features/voice/setting";

import type { DemoAnswer, DemoArea } from "./answers";

const VOICE_OFF: DemoAnswer = {
  status: 403,
  body: { ok: false, error: "voice_disabled" },
};

export function showDemoVoiceButton(organisationId: string): void {
  rememberVoiceControl(organisationId, true);
}

export const voiceArea: DemoArea = (request) => {
  if (!request.path.startsWith("/voice/")) return null;
  if (request.path === "/voice/macs" && request.method === "GET")
    return { status: 200, body: { macs: [] } satisfies VoiceMacList };
  return VOICE_OFF;
};
