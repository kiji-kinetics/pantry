import React from "react";

export type SeenRecords = Readonly<{
  baseline: number;
  opened: Readonly<Record<string, number>>;
}>;

const MAX_OPENED = 600;

function storageKey(organisationId: string): string {
  return `pantry.brain.seen.${organisationId}`;
}

function readSeen(organisationId: string, now: number): SeenRecords {
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(storageKey(organisationId)) ?? "null",
    );
    if (
      typeof raw === "object" &&
      raw !== null &&
      "baseline" in raw &&
      typeof raw.baseline === "number" &&
      "opened" in raw &&
      typeof raw.opened === "object" &&
      raw.opened !== null
    ) {
      const opened: Record<string, number> = {};
      for (const [key, at] of Object.entries(raw.opened))
        if (typeof at === "number") opened[key] = at;
      return { baseline: raw.baseline, opened };
    }
  } catch {}
  return { baseline: now, opened: {} };
}

function writeSeen(organisationId: string, seen: SeenRecords): void {
  try {
    window.localStorage.setItem(
      storageKey(organisationId),
      JSON.stringify(seen),
    );
  } catch {}
}

export function isNewRecord(
  seen: SeenRecords,
  key: string,
  changedAt: number | null,
): boolean {
  return (
    changedAt !== null &&
    changedAt > seen.baseline &&
    changedAt > (seen.opened[key] ?? 0)
  );
}

type SeenStore = Readonly<{
  seen: SeenRecords;
  markOpened: (key: string, changedAt: number | null) => void;
}>;

export function useSeenRecords(organisationId: string): SeenStore {
  const [seen, setSeen] = React.useState<SeenRecords>(() => {
    const read = readSeen(organisationId, Date.now());
    writeSeen(organisationId, read);
    return read;
  });
  const markOpened = React.useCallback(
    (key: string, changedAt: number | null): void => {
      if (changedAt === null) return;
      setSeen((current) => {
        if ((current.opened[key] ?? 0) >= changedAt) return current;
        const entries = Object.entries({ ...current.opened, [key]: changedAt });
        const kept = entries
          .sort((left, right) => right[1] - left[1])
          .slice(0, MAX_OPENED);
        const next = { ...current, opened: Object.fromEntries(kept) };
        writeSeen(organisationId, next);
        return next;
      });
    },
    [organisationId],
  );
  return { seen, markOpened };
}
