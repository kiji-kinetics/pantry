import React from "react";
import { BellRing, Timer, X } from "lucide-react";
import { Link } from "react-router";
import {
  benchTimerClock,
  benchTimerSeconds,
  endBenchTimer,
  startBenchTimer,
  useBenchNow,
  useBenchTimers,
  type BenchTimer,
} from "./bench-timers";
import { BENCH_TIMER_MESSAGES } from "./bench-timers-messages";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import "./bench-timers.css";

/*
 * The two views of the bench timers (`bench-timers.ts`). `BenchTimerButton`
 * is the timer of one step, where the step is. `BenchTimerStrip` is each
 * timer of the Organisation in one row, for the frame of every page.
 */

const NO_TIMER: readonly BenchTimer[] = [];

/**
 * The timer of one step. At rest it is a button with the time of the step.
 * Started, it shows the time that is left and Cancel. At its end it says so
 * and stays until a person stops it.
 */
export function BenchTimerButton(
  props: Readonly<{
    organisationId: string;
    /** One step of one recipe has one timer. */
    id: string;
    /** The words of the strip: the recipe and the number of the step. */
    label: string;
    /** What the timer is for, in the names of its buttons: "step 8". */
    of: string;
    minutes: number;
    /** The time as the button shows it: "35 min". */
    time: string;
    /** The page of the step, for the way back from the strip. */
    href: string | null;
  }>,
): React.ReactNode {
  const { organisationId, id, of } = props;
  const text = useMessages(BENCH_TIMER_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const timer = useBenchTimers(organisationId).find((each) => each.id === id);
  const own = React.useMemo(
    () => (timer === undefined ? NO_TIMER : [timer]),
    [timer],
  );
  const now = useBenchNow(own);
  const seconds = timer === undefined ? null : benchTimerSeconds(timer, now);
  // A press takes its button away: the button in its place takes the focus.
  const part = React.useRef<HTMLSpanElement>(null);
  const pressed = React.useRef(false);
  const started = timer !== undefined;
  React.useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    part.current?.querySelector("button")?.focus();
  }, [started]);
  const press = (act: () => void): void => {
    pressed.current = true;
    act();
  };
  return (
    <span
      ref={part}
      className="bench-timer-step"
      data-state={
        seconds === null ? "idle" : seconds === 0 ? "ended" : "running"
      }
    >
      {seconds === null ? (
        <Button
          aria-label={text.start(props.time, of)}
          onClick={() =>
            press(() =>
              startBenchTimer(organisationId, {
                id,
                label: props.label,
                href: props.href,
                minutes: props.minutes,
              }),
            )
          }
        >
          <Timer size={18} strokeWidth={1.75} aria-hidden="true" />
          {props.time}
        </Button>
      ) : (
        <>
          {seconds === 0 ? (
            <strong className="bench-timer-time">
              <BellRing size={18} strokeWidth={1.75} aria-hidden="true" />
              {text.done}
            </strong>
          ) : (
            <span
              className="bench-timer-time"
              role="timer"
              aria-label={text.left(benchTimerClock(seconds), of)}
            >
              <Timer size={18} strokeWidth={1.75} aria-hidden="true" />
              {benchTimerClock(seconds)}
            </span>
          )}
          <Button
            aria-label={seconds === 0 ? text.stopOf(of) : text.cancelOf(of)}
            onClick={() => press(() => endBenchTimer(organisationId, id))}
          >
            {seconds === 0 ? text.stop : common.cancel}
          </Button>
        </>
      )}
    </span>
  );
}

/**
 * Each timer of the Organisation in one row, the next end first. A running
 * timer shows the time that is left; a timer at its end says so in words and
 * stays until a person stops it. The row says each end to a screen reader.
 * With no timer the row has no box. The frame of the page places it.
 */
export function BenchTimerStrip(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const text = useMessages(BENCH_TIMER_MESSAGES);
  const timers = useBenchTimers(organisationId);
  const now = useBenchNow(timers);
  const said = useEndsSaid(timers, now, text.ended);
  const ordered = [...timers].sort((left, right) => left.endsAt - right.endsAt);
  return (
    <section className="bench-timers" aria-label={text.timers}>
      <p className="visually-hidden" aria-live="assertive">
        {said}
      </p>
      {ordered.length === 0 ? null : (
        <ul>
          {ordered.map((timer) => {
            const seconds = benchTimerSeconds(timer, now);
            return (
              <li
                key={timer.id}
                className="bench-timer"
                data-state={seconds === 0 ? "ended" : "running"}
              >
                {seconds === 0 ? (
                  <BellRing size={18} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Timer size={18} strokeWidth={1.75} aria-hidden="true" />
                )}
                {timer.href === null ? (
                  <span className="bench-timer-label">{timer.label}</span>
                ) : (
                  <Link className="bench-timer-label" to={timer.href}>
                    {timer.label}
                  </Link>
                )}
                {seconds === 0 ? (
                  <>
                    <strong className="bench-timer-time">{text.done}</strong>
                    <Button
                      aria-label={text.stopOf(timer.label)}
                      onClick={() => endBenchTimer(organisationId, timer.id)}
                    >
                      {text.stop}
                    </Button>
                  </>
                ) : (
                  <>
                    <span
                      className="bench-timer-time"
                      role="timer"
                      aria-label={text.left(
                        benchTimerClock(seconds),
                        timer.label,
                      )}
                    >
                      {benchTimerClock(seconds)}
                    </span>
                    <button
                      type="button"
                      className="bench-timer-cancel"
                      aria-label={text.cancelOf(timer.label)}
                      onClick={() => endBenchTimer(organisationId, timer.id)}
                    >
                      <X size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * The sentence for each timer that ended while the strip was on screen. A
 * timer that ended before the page opened is not said again.
 */
function useEndsSaid(
  timers: readonly BenchTimer[],
  now: number,
  say: (label: string) => string,
): string {
  const [said, setSaid] = React.useState("");
  const known = React.useRef<ReadonlySet<string> | null>(null);
  const ended = timers.filter((timer) => timer.endsAt <= now);
  const keys = ended.map((timer) => `${timer.id}:${timer.endsAt}`);
  const shown = keys.join("|");
  React.useEffect(() => {
    const before = known.current;
    known.current = new Set(keys);
    if (before === null) return;
    const fresh = ended.filter((_, index) => !before.has(keys[index] ?? ""));
    if (fresh.length > 0)
      setSaid(fresh.map((timer) => say(timer.label)).join(" "));
    else if (ended.length === 0) setSaid("");
    // The ended timers of this render are in `shown`.
  }, [shown]);
  return said;
}
