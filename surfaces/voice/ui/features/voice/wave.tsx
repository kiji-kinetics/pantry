import React from "react";
import type { VoiceStatus } from "./session";

type VoiceWaveState = "listening" | "hearing" | "transcribing";

export function voiceWaveState(status: VoiceStatus): VoiceWaveState | null {
  switch (status.kind) {
    case "listening":
      return "listening";
    case "capturing":
      return "hearing";
    case "transcribing":
      return "transcribing";
    default:
      return null;
  }
}

export function VoiceWave(
  props: Readonly<{ state: VoiceWaveState; level?: () => number }>,
): React.ReactNode {
  const { state, level } = props;
  const wave = React.useRef<HTMLSpanElement>(null);
  const live =
    state === "hearing" &&
    level !== undefined &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
  React.useEffect(() => {
    const element = wave.current;
    if (!live || element === null || level === undefined) return;
    return followLevel(element, level);
  }, [live, level]);
  return (
    <span
      ref={wave}
      className="voice-wave"
      data-state={state}
      data-live={live ? "" : undefined}
      aria-hidden="true"
    >
      <span />
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

const RELEASE = 0.9;

export function followVoiceLevel(
  level: () => number,
  draw: (loudness: number, time: number) => void,
): () => void {
  let loudness = 0;
  let frame = requestAnimationFrame(function next(time: number) {
    loudness = Math.max(level(), loudness * RELEASE);
    draw(loudness, time);
    frame = requestAnimationFrame(next);
  });
  return () => cancelAnimationFrame(frame);
}

function followLevel(element: HTMLElement, level: () => number): () => void {
  const bars = [...element.children].filter(
    (bar): bar is HTMLElement => bar instanceof HTMLElement,
  );
  const shapes = bars.map((bar) => {
    const style = getComputedStyle(bar);
    return {
      rest: Number(style.getPropertyValue("--voice-wave-rest")) || 0.5,
      peak: Number(style.getPropertyValue("--voice-wave-peak")) || 1,
      pace:
        Number.parseFloat(style.getPropertyValue("--voice-wave-pace")) || 500,
    };
  });
  const stop = followVoiceLevel(level, (loudness, time) => {
    bars.forEach((bar, index) => {
      const { rest, peak, pace } = shapes[index]!;
      const sway = 0.7 + 0.3 * Math.sin((time / pace) * 3 + index * 1.7);
      const scale = rest * 0.6 + (peak - rest * 0.6) * loudness * sway;
      bar.style.scale = `1 ${scale.toFixed(3)}`;
    });
  });
  return () => {
    stop();
    for (const bar of bars) bar.style.removeProperty("scale");
  };
}
