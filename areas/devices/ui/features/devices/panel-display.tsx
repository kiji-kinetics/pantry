import React from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { isRecord } from "@kiji-kinetics/std";
import { useMessages } from "@kiji-kinetics/ui/language";
import type {
  PanelFeed,
  PanelFact,
  Widget,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import {
  ReadingValue,
  widgetStyle,
  widgetLabel,
  clipsContent,
} from "./panel-canvas";
import { PANEL_MESSAGES } from "./panel-messages";
import "./panel-editor.css";

type Timer =
  { kind: "running"; end: number } | { kind: "paused"; seconds: number };
function restoreTimer(key: string, initial: number): Timer {
  const reset: Timer = { kind: "paused", seconds: initial };
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!isRecord(raw) || raw.initial !== initial) return reset;
    if (
      raw.kind === "paused" &&
      typeof raw.seconds === "number" &&
      Number.isSafeInteger(raw.seconds) &&
      raw.seconds >= 0 &&
      raw.seconds <= initial
    )
      return { kind: "paused", seconds: raw.seconds };
    if (
      raw.kind === "running" &&
      typeof raw.end === "number" &&
      Number.isSafeInteger(raw.end) &&
      raw.end > 0 &&
      raw.end <= Date.now() + initial * 1000
    )
      return { kind: "running", end: raw.end };
  } catch {
  }
  return reset;
}
function TimerButton({
  minutes,
  storageKey,
}: Readonly<{ minutes: number; storageKey: string }>) {
  const words = useMessages(PANEL_MESSAGES);
  const initial = minutes * 60;
  const [timer, setTimer] = React.useState<Timer>(() =>
    restoreTimer(storageKey, initial),
  );
  React.useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...timer, initial }));
    } catch {
    }
  }, [storageKey, timer, initial]);
  const [now, setNow] = React.useState(Date.now);
  const seconds =
    timer.kind === "paused"
      ? timer.seconds
      : Math.max(0, Math.ceil((timer.end - now) / 1000));
  const running = seconds > 0 && timer.kind === "running";
  React.useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [running]);
  let action = words.start;
  if (running) action = words.pause;
  if (!seconds) action = words.reset;
  let ActionIcon = Play;
  if (running) ActionIcon = Pause;
  if (!seconds) ActionIcon = RotateCcw;
  return (
    <button
      onClick={() => {
        if (!seconds) setTimer({ kind: "paused", seconds: initial });
        else if (running) setTimer({ kind: "paused", seconds });
        else {
          const start = Date.now();
          setNow(start);
          setTimer({ kind: "running", end: start + seconds * 1000 });
        }
      }}
    >
      <strong>
        {String(Math.floor(seconds / 60)).padStart(2, "0")}:
        {String(seconds % 60).padStart(2, "0")}
      </strong>
      <small className="panel-timer-action">
        <ActionIcon
          size={12}
          fill={seconds ? "currentColor" : "none"}
          aria-hidden="true"
        />
        {action}
      </small>
    </button>
  );
}
function Fact({
  panelId,
  widget,
  fact,
  online,
}: Readonly<{
  panelId: string;
  widget: Widget;
  fact: PanelFact | undefined;
  online: boolean;
}>) {
  const words = useMessages(PANEL_MESSAGES);
  const { content } = widget;
  if (content.kind === "text") return <em>{content.text}</em>;
  if (content.kind === "timer")
    return (
      <TimerButton
        key={content.minutes}
        storageKey={timerKey(panelId, widget.id)}
        minutes={content.minutes}
      />
    );
  if (!online) return <em>{words.offline}</em>;
  if (fact?.kind === "state")
    return <em data-tone={fact.state}>{words[fact.state]}</em>;
  if (
    fact?.kind === "value" &&
    content.kind !== "status" &&
    content.binding.kind === "measure"
  )
    return (
      <ReadingValue
        widget={widget}
        points={fact.points}
        unit={content.binding.unit}
      />
    );
  return <em>{words.missing}</em>;
}
function timerKey(panelId: string, widgetId: string) {
  return "pantry.timer." + panelId + "." + widgetId;
}
export function forgetPanelTimers(feed: PanelFeed, next: PanelFeed | null) {
  for (const widget of feed.widgets) {
    if (widget.content.kind !== "timer") continue;
    if (
      next?.panelId === feed.panelId &&
      next.widgets.some(
        (item) => item.id === widget.id && item.content.kind === "timer",
      )
    )
      continue;
    try {
      localStorage.removeItem(timerKey(feed.panelId, widget.id));
    } catch {
    }
  }
}
export function PanelDisplay({
  feed,
  online,
  applied,
}: Readonly<{
  feed: PanelFeed | null;
  online: boolean;
  applied: (feed: PanelFeed) => Promise<void>;
}>) {
  const words = useMessages(PANEL_MESSAGES);
  const ref = React.useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = React.useState(false);
  React.useLayoutEffect(() => {
    const screen = ref.current;
    if (!screen) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        screen.style.setProperty(
          "--panel-scale",
          String(
            Math.min(entry.contentRect.width, entry.contentRect.height) / 480,
          ),
        );
    });
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, [feed?.revision]);
  React.useLayoutEffect(() => {
    if (!online || !feed || !ref.current) return;
    const screen = ref.current;
    const frame = requestAnimationFrame(() => {
      const invalid = clipsContent(screen);
      setClipped(invalid);
      if (!invalid) void applied(feed);
    });
    return () => cancelAnimationFrame(frame);
  }, [feed, online, applied]);
  if (!feed?.revision)
    return (
      <div className="tv-message">
        <h1>{online ? words.waiting : words.offline}</h1>
      </div>
    );
  return (
    <div className="panel-player">
      <div className="panel-screen" ref={ref}>
        <div className="panel-strip">
          <b>{feed.name}</b>
          <span>{online ? "v" + feed.revision : words.offline}</span>
        </div>
        {feed.widgets.map((widget, index) => (
          <div
            key={widget.id}
            className="panel-widget"
            data-kind={widget.content.kind}
            style={widgetStyle(widget)}
          >
            <span>
              {widgetLabel(widget, undefined, words[widget.content.kind])}
            </span>
            <Fact
              panelId={feed.panelId}
              widget={widget}
              fact={feed.facts[index]}
              online={online}
            />
          </div>
        ))}
        {clipped ? <div className="panel-blocked">{words.clipped}</div> : null}
      </div>
    </div>
  );
}
