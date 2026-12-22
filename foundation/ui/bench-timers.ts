import React from "react";
import { isRecord } from "@kiji-kinetics/std";
import { playChime } from "./chime";

/*
 * The timers of the bench: a baker starts one on a step that needs no hands
 * (an oven, a rest, a chill), and it runs while the baker works on another
 * page. A timer lives in this browser only: its end is a time of this
 * device, kept in `localStorage` for each Organisation, so it survives a
 * reload. Nothing goes to the Platform, and nothing reads it: a shop with no
 * timer costs nothing, and a timer costs nothing either.
 */

export type BenchTimer = Readonly<{
  /** What the timer is for: one step of one recipe has one timer. */
  id: string;
  /** The words of the strip: the recipe and the number of the step. */
  label: string;
  /** The page that started it, for the way back; null for none. */
  href: string | null;
  /** When it ends, in the time of this device. */
  endsAt: number;
}>;

/** A timer at its end plays the chime this many times, then it is silent. */
const RINGS = 5;
const RING_GAP_MS = 2_500;
/** The longest wait of `setTimeout`. */
const LONGEST_WAIT_MS = 2 ** 31 - 1;
const NONE: readonly BenchTimer[] = [];

function storageKey(organisationId: string): string {
  return `pantry:bench-timers:${organisationId}`;
}

/** The timers of each Organisation that this page read. */
const read = new Map<string, readonly BenchTimer[]>();
const listeners = new Set<() => void>();
/** The ends that this page saw: each one rings one time. */
const rung = new Set<string>();
let audio: AudioContext | null = null;
let nextEnd: ReturnType<typeof setTimeout> | null = null;
let nextRing: ReturnType<typeof setTimeout> | null = null;
let waitsForTouch = false;

function parsed(raw: string | null): readonly BenchTimer[] {
  if (raw === null) return NONE;
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return NONE;
  }
  if (!Array.isArray(stored)) return NONE;
  const timers = stored.flatMap((timer: unknown): BenchTimer[] =>
    isRecord(timer) &&
    typeof timer.id === "string" &&
    typeof timer.label === "string" &&
    (timer.href === null || typeof timer.href === "string") &&
    typeof timer.endsAt === "number" &&
    Number.isFinite(timer.endsAt)
      ? [
          {
            id: timer.id,
            label: timer.label,
            href: timer.href,
            endsAt: timer.endsAt,
          },
        ]
      : [],
  );
  return timers.length === 0 ? NONE : timers;
}

function timersOf(organisationId: string): readonly BenchTimer[] {
  const known = read.get(organisationId);
  if (known !== undefined) return known;
  let timers = NONE;
  try {
    timers = parsed(localStorage.getItem(storageKey(organisationId)));
  } catch {
    // A browser that refuses storage keeps the timers for the visit.
  }
  read.set(organisationId, timers);
  return timers;
}

function keep(organisationId: string, timers: readonly BenchTimer[]): void {
  read.set(organisationId, timers.length === 0 ? NONE : timers);
  try {
    if (timers.length === 0)
      localStorage.removeItem(storageKey(organisationId));
    else
      localStorage.setItem(storageKey(organisationId), JSON.stringify(timers));
  } catch {
    // The timers still run until the page closes.
  }
  changed();
}

function changed(): void {
  watch();
  for (const listener of listeners) listener();
}

type KeptTimer = Readonly<{
  organisationId: string;
  /** One end of one timer: a timer that starts again has a new end. */
  key: string;
  endsAt: number;
}>;

function everyTimer(): readonly KeptTimer[] {
  return [...read].flatMap(([organisationId, timers]) =>
    timers.map((timer) => ({
      organisationId,
      key: `${organisationId}:${timer.id}:${timer.endsAt}`,
      endsAt: timer.endsAt,
    })),
  );
}

/**
 * Rings for each timer that passed its end, and waits for the next end. One
 * `setTimeout` runs while a timer runs; with no timer, nothing runs. A page
 * that opens or wakes after an end rings then, if a touch has let it sound.
 */
function watch(): void {
  const now = Date.now();
  const timers = everyTimer();
  let rings = false;
  for (const timer of timers) {
    if (timer.endsAt > now || rung.has(timer.key)) continue;
    rung.add(timer.key);
    rings = true;
    // A new list tells each reader that one of its timers ended.
    read.set(timer.organisationId, [...timersOf(timer.organisationId)]);
  }
  for (const key of rung)
    if (!timers.some((timer) => timer.key === key)) rung.delete(key);
  if (rings) ring(RINGS);
  if (nextEnd !== null) clearTimeout(nextEnd);
  const ends = timers
    .filter((timer) => timer.endsAt > now)
    .map((timer) => timer.endsAt);
  nextEnd =
    ends.length === 0
      ? null
      : setTimeout(
          changed,
          Math.min(LONGEST_WAIT_MS, Math.min(...ends) - now + 20),
        );
  // After a reload no touch has come yet: the first one lets the end sound.
  if (ends.length > 0 && audio === null && !waitsForTouch) {
    waitsForTouch = true;
    window.addEventListener("pointerdown", touched, { capture: true });
    window.addEventListener("keydown", touched, { capture: true });
  }
}

function touched(): void {
  waitsForTouch = false;
  window.removeEventListener("pointerdown", touched, { capture: true });
  window.removeEventListener("keydown", touched, { capture: true });
  wakeSound();
}

/** Makes the sound ready. A browser allows it only in a touch or a key. */
function wakeSound(): void {
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") void audio.resume().catch(ignore);
  } catch {
    // A browser with no sound still shows the end of a timer.
  }
}

/** The chime, again every few seconds while an ended timer is on screen. */
function ring(left: number): void {
  if (nextRing !== null) clearTimeout(nextRing);
  nextRing = null;
  const now = Date.now();
  if (left === 0 || !everyTimer().some((timer) => timer.endsAt <= now)) return;
  if (audio !== null) void playChime(audio).catch(ignore);
  nextRing = setTimeout(ring, RING_GAP_MS, left - 1);
}

/** Another tab of this browser started or ended a timer. */
function storageChanged(event: StorageEvent): void {
  if (event.key !== null && !event.key.startsWith(storageKey(""))) return;
  const organisations = [...read.keys()];
  read.clear();
  organisations.forEach(timersOf);
  changed();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("storage", storageChanged);
    // A tablet that slept runs no clock: it looks again when it wakes.
    document.addEventListener("visibilitychange", changed);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.removeEventListener("storage", storageChanged);
    document.removeEventListener("visibilitychange", changed);
  };
}

/**
 * Starts a timer, or starts the timer of the same `id` again. Call it in the
 * press that starts it: the press is the touch that lets the end sound.
 */
export function startBenchTimer(
  organisationId: string,
  timer: Omit<BenchTimer, "endsAt"> & Readonly<{ minutes: number }>,
): void {
  wakeSound();
  const { minutes, ...kept } = timer;
  keep(organisationId, [
    ...timersOf(organisationId).filter((other) => other.id !== timer.id),
    { ...kept, endsAt: Date.now() + minutes * 60_000 },
  ]);
}

/** Takes a timer away: a cancel while it runs, a dismiss after its end. */
export function endBenchTimer(organisationId: string, id: string): void {
  keep(
    organisationId,
    timersOf(organisationId).filter((timer) => timer.id !== id),
  );
}

/**
 * Takes each timer of an Organisation away. The demo starts its clock again
 * on each load, so a timer of the load before would end at a wrong time.
 */
export function clearBenchTimers(organisationId: string): void {
  if (timersOf(organisationId).length > 0) keep(organisationId, NONE);
}

/** The timers of an Organisation in this browser, in the order of their start. */
export function useBenchTimers(organisationId: string): readonly BenchTimer[] {
  const timers = React.useSyncExternalStore(
    subscribe,
    timersOf.bind(null, organisationId),
  );
  // The first read of a page waits for the ends of the timers that it found.
  React.useEffect(watch, [organisationId]);
  return timers;
}

/**
 * The time of this device, for the time that each timer has left. The reader
 * renders again at each second of a running timer, and not at all with none.
 */
export function useBenchNow(timers: readonly BenchTimer[]): number {
  const [ticks, tick] = React.useReducer((count: number) => count + 1, 0);
  React.useEffect(() => {
    const now = Date.now();
    const waits = timers
      .filter((timer) => timer.endsAt > now)
      .map((timer) => (timer.endsAt - now) % 1000 || 1000);
    if (waits.length === 0) return undefined;
    const next = setTimeout(tick, Math.min(...waits) + 10);
    return () => clearTimeout(next);
  }, [timers, ticks]);
  return Date.now();
}

/** The time that a timer has left, in whole seconds; 0 at and after its end. */
export function benchTimerSeconds(timer: BenchTimer, now: number): number {
  return Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}

/** The time left as a clock shows it: "34:59", or "2:05:00" from one hour. */
export function benchTimerClock(seconds: number): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours === 0
    ? `${minutes}:${two(seconds % 60)}`
    : `${hours}:${two(minutes)}:${two(seconds % 60)}`;
}

function ignore(): void {}
