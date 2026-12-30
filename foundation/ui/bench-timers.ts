import React from "react";
import { isRecord } from "@kiji-kinetics/std";
import { playChime } from "./chime";

export type BenchTimer = Readonly<{
  id: string;
  label: string;
  href: string | null;
  endsAt: number;
}>;

const RINGS = 5;
const RING_GAP_MS = 2_500;
const LONGEST_WAIT_MS = 2 ** 31 - 1;
const NONE: readonly BenchTimer[] = [];

function storageKey(organisationId: string): string {
  return `pantry:bench-timers:${organisationId}`;
}

const read = new Map<string, readonly BenchTimer[]>();
const listeners = new Set<() => void>();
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
  } catch {}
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
  } catch {}
  changed();
}

function changed(): void {
  watch();
  for (const listener of listeners) listener();
}

type KeptTimer = Readonly<{
  organisationId: string;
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

function watch(): void {
  const now = Date.now();
  const timers = everyTimer();
  let rings = false;
  for (const timer of timers) {
    if (timer.endsAt > now || rung.has(timer.key)) continue;
    rung.add(timer.key);
    rings = true;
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

function wakeSound(): void {
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") void audio.resume().catch(ignore);
  } catch {}
}

function ring(left: number): void {
  if (nextRing !== null) clearTimeout(nextRing);
  nextRing = null;
  const now = Date.now();
  if (left === 0 || !everyTimer().some((timer) => timer.endsAt <= now)) return;
  if (audio !== null) void playChime(audio).catch(ignore);
  nextRing = setTimeout(ring, RING_GAP_MS, left - 1);
}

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

export function endBenchTimer(organisationId: string, id: string): void {
  keep(
    organisationId,
    timersOf(organisationId).filter((timer) => timer.id !== id),
  );
}

export function clearBenchTimers(organisationId: string): void {
  if (timersOf(organisationId).length > 0) keep(organisationId, NONE);
}

export function useBenchTimers(organisationId: string): readonly BenchTimer[] {
  const timers = React.useSyncExternalStore(
    subscribe,
    timersOf.bind(null, organisationId),
  );
  React.useEffect(watch, [organisationId]);
  return timers;
}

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

export function benchTimerSeconds(timer: BenchTimer, now: number): number {
  return Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}

export function benchTimerClock(seconds: number): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours === 0
    ? `${minutes}:${two(seconds % 60)}`
    : `${hours}:${two(minutes)}:${two(seconds % 60)}`;
}

function ignore(): void {}
