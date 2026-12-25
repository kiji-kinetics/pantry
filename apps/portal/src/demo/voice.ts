import type { VoiceMacList } from "@kiji-kinetics/control-api";
import { rememberVoiceControl } from "@kiji-kinetics/surface-voice/ui/features/voice/setting";

import type { DemoAnswer, DemoArea } from "./answers";

/*
 * Voice control in the demo (Plan 82). The voice button shows in the top row
 * of each page, and voice control is off for the demo's workspace: each voice
 * request gets the refusal of a workspace with voice turned off. The session
 * then stops before it opens the microphone or loads a voice file, and no
 * command goes to a speech engine. The demo has no shop Mac.
 */

/** Pantry's answer when the workspace's voice control is off. */
const VOICE_OFF: DemoAnswer = {
  status: 403,
  body: { ok: false, error: "voice_disabled" },
};

/** Voice is on for the demo on this device, so the page shows the voice button. */
export function showDemoVoiceButton(organisationId: string): void {
  rememberVoiceControl(organisationId, true);
}

export const voiceArea: DemoArea = (request) => {
  if (!request.path.startsWith("/voice/")) return null;
  // Pantry lists the Macs also while voice is off; the demo shop has none.
  if (request.path === "/voice/macs" && request.method === "GET")
    return { status: 200, body: { macs: [] } satisfies VoiceMacList };
  return VOICE_OFF;
};
