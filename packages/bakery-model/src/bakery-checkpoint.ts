import { isRecord } from "@kiji-kinetics/std";

const CHECKPOINT_ENVELOPE_SCHEMA = 1;

export function checkpointBody(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  if (raw.schema === CHECKPOINT_ENVELOPE_SCHEMA && "payload" in raw)
    return isRecord(raw.payload) ? raw.payload : null;
  return raw;
}
