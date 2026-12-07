import { sha256Hex } from "@kiji-kinetics/std";
import { refused, type HostArtifact, type HostReply } from "./host-protocol.ts";
import { parseSha256Hex, type Sha256Hex } from "./identity.ts";
import {
  RECORDING_PACK_SCHEMA_VERSION,
  RECORDING_PACK_TARGET_BYTES,
  packRecordings,
} from "./recording-pack.ts";
import type { ArtifactEntry } from "./saved-run.ts";

/**
 * The recordings of one host session: the open pack, the index that a save
 * names, and the queue of artifacts that the caller has not stored yet. The
 * caller reads one artifact at a time and acknowledges it after its bytes are
 * stored.
 */

/** The most bytes of recording packs that wait in the queue behind the first. */
const QUEUE_LIMIT_BYTES = 4 * 1024 * 1024;

export type Recordings = {
  /** Recordings accepted since the last pack was closed. */
  open: Readonly<{ digest: Sha256Hex; content: string }>[];
  openBytes: number;
  /** Every pack and checkpoint a save must index. */
  readonly index: ArtifactEntry[];
  /** Stored artifacts not yet handed to the caller. */
  readonly pending: HostArtifact[];
  acknowledged: Sha256Hex | null;
};

/** `index` names the recordings of an earlier execution of the run. */
export function newRecordings(index: readonly ArtifactEntry[]): Recordings {
  return {
    open: [],
    openBytes: 0,
    index: [...index],
    pending: [],
    acknowledged: null,
  };
}

/** Whether the open pack is full. After a close that worked, it is empty. */
export function packDue(recordings: Recordings): boolean {
  return recordings.openBytes >= RECORDING_PACK_TARGET_BYTES;
}

/**
 * Closes the open pack and puts it in the queue. A refusal changes nothing:
 * the recordings stay open, and a later close can take them.
 */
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
  // An empty queue takes a pack of any size that `packRecordings` allows.
  // The limit is for the packs behind it: a refusal ends when the caller
  // stores the queue. A limit that also counted a lone pack refused a pack
  // over the limit each time, and the run could not move or save again.
  if (
    waitingBytes > 0 &&
    waitingBytes + packed.value.length > QUEUE_LIMIT_BYTES
  )
    return refused("recording_queue_limit", waitingBytes + packed.value.length);
  // A pack is ASCII, so its text digest is its byte digest.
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

/**
 * Keeps one accepted recording, and closes the pack when it is full. The
 * physics that made the recording is accepted, so a pack that the queue
 * cannot take is no fault: it stays open, `packDue` stays true, the drive
 * hands the run back, and the next drive or save reports the refusal.
 */
export async function retainRecording(
  recordings: Recordings,
  recording: Readonly<{ digest: Sha256Hex; content: string }>,
): Promise<void> {
  recordings.open.push(recording);
  recordings.openBytes += recording.content.length;
  if (packDue(recordings)) await closePack(recordings);
}

/** The next artifact, after the acknowledgement of the one before it. */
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
