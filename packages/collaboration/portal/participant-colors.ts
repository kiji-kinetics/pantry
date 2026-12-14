/**
 * The colour of each person in a room: one palette and one rule for the
 * module (Plan 111). A person keeps the colour of their user id where it is
 * free, and two people in one room never share a colour while the palette
 * has one left. Each tab of one person has that person's colour. The order
 * is by user id, so each screen gives the same colours.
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
  const users = [
    ...new Set(participants.map((participant) => participant.userId)),
  ].sort((a, b) => a.localeCompare(b));
  const used = new Set<number>();
  const byUser = new Map<string, string>();
  for (const userId of users) {
    let index = hashText(userId) % PARTICIPANT_PALETTE.length;
    for (let step = 0; step < PARTICIPANT_PALETTE.length; step += 1) {
      const candidate = (index + step) % PARTICIPANT_PALETTE.length;
      if (!used.has(candidate)) {
        index = candidate;
        used.add(candidate);
        break;
      }
    }
    byUser.set(userId, PARTICIPANT_PALETTE[index] ?? PARTICIPANT_PALETTE[0]);
  }
  return new Map(
    participants.map((participant) => [
      participant.sessionId,
      byUser.get(participant.userId) ?? PARTICIPANT_PALETTE[0],
    ]),
  );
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
