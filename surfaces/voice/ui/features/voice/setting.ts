import type { ChatTranscriptionPath } from "@kiji-kinetics/control-api";
import { isLanguage, type Language } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/**
 * The voice settings that this browser keeps (Plan 82). The setting is for one
 * member's browser profile on one device. This module holds no voice code, so
 * the workspace frame can read the setting without the voice bundle.
 */

function onKey(organisationId: string): string {
  return `pantry.voice.on.${organisationId}`;
}

function hostKey(organisationId: string): string {
  return `pantry.voice.host.${organisationId}`;
}

function languageKey(organisationId: string): string {
  return `pantry.voice.language.${organisationId}`;
}

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // The setting then lasts only for this page.
  }
}

export function voiceControlIsOn(organisationId: string): boolean {
  return readStored(onKey(organisationId)) === "on";
}

export function rememberVoiceControl(
  organisationId: string,
  on: boolean,
): void {
  writeStored(onKey(organisationId), on ? "on" : null);
}

/**
 * The host that this device sends commands to. The shop Mac is the default,
 * with the cloud as its fallback. A person who chooses the cloud sends every
 * command to Workers AI, and this device sends nothing to the Mac.
 */
export function voiceHostChoice(organisationId: string): ChatTranscriptionPath {
  return readStored(hostKey(organisationId)) === "workers_ai"
    ? "workers_ai"
    : "shop_mac";
}

export function rememberVoiceHost(
  organisationId: string,
  host: ChatTranscriptionPath,
): void {
  writeStored(hostKey(organisationId), host === "workers_ai" ? host : null);
}

/**
 * The language of the commands that this device takes (VOX-01, Japanese
 * commands). Before a person chooses, it is the Portal language of the member.
 */
export function voiceLanguageChoice(organisationId: string): Language {
  const stored = readStored(languageKey(organisationId));
  return isLanguage(stored) ? stored : portalLanguage();
}

export function rememberVoiceLanguage(
  organisationId: string,
  language: Language,
): void {
  writeStored(languageKey(organisationId), language);
}
