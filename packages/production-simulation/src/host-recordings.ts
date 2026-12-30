import { sha256Hex } from "@kiji-kinetics/std";
import { refused, type HostArtifact, type HostReply } from "./host-protocol.ts";
import { parseSha256Hex, type Sha256Hex } from "./identity.ts";
import {
  RECORDING_PACK_SCHEMA_VERSION,
  RECORDING_PACK_TARGET_BYTES,
  packRecordings,
} from "./recording-pack.ts";
import type { ArtifactEntry } from "./saved-run.ts";

const QUEUE_LIMIT_BYTES = 4 * 1024 * 1024;

export type Recordings = {
  open: Readonly<{ digest: Sha256Hex; content: string }>[];
  openBytes: number;
  readonly index: ArtifactEntry[];
  readonly pending: HostArtifact[];
  acknowledged: Sha256Hex | null;
};

export function newRecordings(index: readonly ArtifactEntry[]): Recordings {
  return {
    open: [],
    openBytes: 0,
    index: [...index],
    pending: [],
    acknowledged: null,
  };
}

export function packDue(recordings: Recordings): boolean {
  return recordings.openBytes >= RECORDING_PACK_TARGET_BYTES;
}

export async function closePack(
  recordings: Recordings,
): Promise<HostReply | null> {
  if (recordings.open.length === 0) return null;
  const packed = packRecordings(recordings.open);
  if (!packed.ok) return refused("recording_not_packed", packed.error);
  let waitingBytes = 0;
  for (const pending of recordings.pending)
    if (pending.role === "recording-segment")
      waitingBytes += pending.byteLength;
  if (
    waitingBytes > 0 &&
    waitingBytes + packed.value.length > QUEUE_LIMIT_BYTES
  )
    return refused("recording_queue_limit", waitingBytes + packed.value.length);
  const digest = parseSha256Hex(await sha256Hex(packed.value));
  if (!digest.ok) return refused("recording_not_packed", digest.error);
  const entry: ArtifactEntry = {
    role: "recording-segment",
    digest: digest.value,
    byteLength: packed.value.length,
    schemaVersion: RECORDING_PACK_SCHEMA_VERSION,
    binding: null,
  };
  recordings.index.push(entry);
  recordings.pending.push({ ...entry, content: packed.value });
  recordings.open = [];
  recordings.openBytes = 0;
  return null;
}

export async function retainRecording(
  recordings: Recordings,
  recording: Readonly<{ digest: Sha256Hex; content: string }>,
): Promise<void> {
  recordings.open.push(recording);
  recordings.openBytes += recording.content.length;
  if (packDue(recordings)) await closePack(recordings);
}

export function offerArtifact(
  recordings: Recordings,
  acknowledged: unknown,
): HostReply {
  if (acknowledged !== null) {
    const digest = parseSha256Hex(acknowledged);
    if (!digest.ok) return refused("invalid_artifact_acknowledgement", null);
    if (recordings.pending[0]?.digest === digest.value) {
      recordings.pending.shift();
      recordings.acknowledged = digest.value;
    } else if (recordings.acknowledged !== digest.value) {
      return refused("artifact_acknowledgement_differs", null);
    }
  }
  return { kind: "artifact", artifact: recordings.pending[0] ?? null };
}
