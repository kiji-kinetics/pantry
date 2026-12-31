import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Messages } from "@kiji-kinetics/std/language";

type Words = Messages<string>;

export const READ_TOOL_CAPABILITY = CAPABILITY_KEYS.portalPagesRead;

export function toolNameOf(id: string): string {
  return id.replaceAll(".", "_");
}

export function searchWords({
  title,
  words,
}: Readonly<{ title: Words; words: Words | null }>): Words {
  return {
    en: `${title.en} ${words?.en ?? ""}`.trim(),
    ja: `${title.ja} ${words?.ja ?? ""}`.trim(),
  };
}
