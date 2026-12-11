/**
 * The colour of each person in a room: one palette and one rule for the
 * module (Plan 111). A person keeps the colour of their user id where it is
 * free, and two people in one room never share a colour while the palette
 * has one left. The order is by session id, so each screen gives the same
 * colours.
 */
const PARTICIPANT_PALETTE = [
  "#0d9488",
  "#e11d48",
  "#2563eb",
  "#d97706",
  "#7c3aed",
  "#16a34a",
  "#dc2626",
  "#0284c7",
] as const;

type ColoredParticipant = Readonly<{ sessionId: string; userId: string }>;

/** The colour of each session of a room, by session id. */
export function participantColors(
  participants: readonly ColoredParticipant[],
): ReadonlyMap<string, string> {
  const ordered = [...participants].sort((a, b) =>
    a.sessionId.localeCompare(b.sessionId),
  );
  const used = new Set<number>();
  const colors = new Map<string, string>();
  for (const participant of ordered) {
    let index = hashText(participant.userId) % PARTICIPANT_PALETTE.length;
    for (let step = 0; step < PARTICIPANT_PALETTE.length; step += 1) {
      const candidate = (index + step) % PARTICIPANT_PALETTE.length;
      if (!used.has(candidate)) {
        index = candidate;
        used.add(candidate);
        break;
      }
    }
    colors.set(
      participant.sessionId,
      PARTICIPANT_PALETTE[index] ?? PARTICIPANT_PALETTE[0],
    );
  }
  return colors;
}

/** The colour of one session, or the first colour for an unknown session. */
export function participantColor(
  colors: ReadonlyMap<string, string>,
  sessionId: string,
): string {
  return colors.get(sessionId) ?? PARTICIPANT_PALETTE[0];
}

function hashText(input: string): number {
  let hash = 2166136261;
  for (const character of input) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return Math.abs(hash);
}
