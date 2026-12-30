import type { PurgeCatalogueEntry } from "@kiji-kinetics/tenancy/data/purge-catalogue";

export const VOICE_PURGE_ENTRIES = [
  {
    order: 1850,
    table: "voice_confirmation",
    action: "erase",
    statement: "DELETE FROM voice_confirmation",
  },
  {
    order: 1860,
    table: "voice_mac",
    action: "erase",
    statement: "DELETE FROM voice_mac",
  },
  {
    order: 1870,
    table: "voice_transcription_use",
    action: "erase",
    statement: "DELETE FROM voice_transcription_use",
  },
] as const satisfies readonly PurgeCatalogueEntry[];
