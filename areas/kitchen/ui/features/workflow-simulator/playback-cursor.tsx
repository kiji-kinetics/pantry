import React from "react";
import { LiveText, useLiveEffect } from "../production-run/shared/live";
import { PlaybackTimeContext } from "./simulator-playback";

export { PlaybackTimeContext };

/** The playback cursor of a timeline lane, moved by a style write on each frame. */
export function PlaybackCursor(
  props: Readonly<{ end: number }>,
): React.ReactNode {
  const time = React.useContext(PlaybackTimeContext);
  const cursor = React.useRef<HTMLSpanElement>(null);
  useLiveEffect(time, (seconds) => {
    if (cursor.current !== null)
      cursor.current.style.left = `${(seconds / props.end) * 100}%`;
  });
  return <span ref={cursor} className="workflow-cursor" />;
}

/** Text of the live playback time, written to the DOM on each frame. */
export function PlaybackTimeText(
  props: Readonly<{
    text: (seconds: number) => string;
    as?: "output" | "span" | "strong";
  }> &
    Omit<React.HTMLAttributes<HTMLElement>, "children">,
): React.ReactNode {
  const time = React.useContext(PlaybackTimeContext);
  return <LiveText source={time} {...props} />;
}

/**
 * A range input on the live playback time. Its thumb, its value text and its
 * progress fill follow the clock; a person's input seeks.
 */
export function PlaybackScrubber(
  props: Readonly<{
    end: number;
    valueText?: (seconds: number) => string;
    progressProperty?: string;
  }> &
    Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "type">,
): React.ReactNode {
  const { end, valueText, progressProperty, ...rest } = props;
  const time = React.useContext(PlaybackTimeContext);
  const input = React.useRef<HTMLInputElement>(null);
  useLiveEffect(time, (seconds) => {
    const node = input.current;
    if (node === null) return;
    node.value = String(seconds);
    if (valueText !== undefined)
      node.setAttribute("aria-valuetext", valueText(seconds));
    if (progressProperty !== undefined)
      node.style.setProperty(
        progressProperty,
        `${(seconds / Math.max(1, end)) * 100}%`,
      );
  });
  return <input ref={input} type="range" max={end} {...rest} />;
}

/**
 * A playback time as a clock of the time since the run started: "0:42",
 * "12:05" or "1:10:49". A person reads a production in minutes, not in
 * raw seconds.
 */
export function elapsedText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return hours === 0
    ? `${minutes}:${rest}`
    : `${hours}:${String(minutes).padStart(2, "0")}:${rest}`;
}
