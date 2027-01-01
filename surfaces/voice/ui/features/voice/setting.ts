import type {
  ChatTranscriptionPath,
  VoiceHearers,
} from "@kiji-kinetics/control-api";
import { isLanguage, type Language } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import React from "react";

const watchers = new Set<() => void>();

function onKey(organisationId: string): string {
  return `pantry.voice.on.${organisationId}`;
}

function hostKey(organisationId: string): string {
  return `pantry.voice.host.${organisationId}`;
}

function hearersKey(organisationId: string): string {
  return `pantry.voice.hearers.${organisationId}`;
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
  } catch {}
}

export function voiceControlIsOn(organisationId: string): boolean {
  return readStored(onKey(organisationId)) === "on";
}

export function rememberVoiceControl(
  organisationId: string,
  on: boolean,
): void {
  writeStored(onKey(organisationId), on ? "on" : null);
  for (const watcher of watchers) watcher();
}

function watchVoiceControl(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

export function useVoiceControlOn(organisationId: string): boolean {
  const read = (): boolean => voiceControlIsOn(organisationId);
  return React.useSyncExternalStore(watchVoiceControl, read, read);
}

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

export function voiceHearersChoice(organisationId: string): VoiceHearers {
  return readStored(hearersKey(organisationId)) === "person"
    ? "person"
    : "shop";
}

export function rememberVoiceHearers(
  organisationId: string,
  hearers: VoiceHearers,
): void {
  writeStored(
    hearersKey(organisationId),
    hearers === "person" ? hearers : null,
  );
}
