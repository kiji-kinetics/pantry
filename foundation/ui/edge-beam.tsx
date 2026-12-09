import React from "react";
import { VoiceBeam } from "voice-glow";
import { joinClasses } from "./class-name";
import "./edge-beam.css";

/**
 * The Kiji colours, centre first and then the pairs outward: apricot at the
 * centre, lavender beside it. All seven slots are set, so no colour of the
 * default palette shows at the sides.
 */
const KIJI_COLORS = [
  "#f0a877",
  "#b9aef2",
  "#b9aef2",
  "#f2c3a2",
  "#f2c3a2",
  "#dcd6fa",
  "#dcd6fa",
];
const KIJI_BAND = {
  core: "#f0a877",
  above: "#f2c3a2",
  mid: "#b9aef2",
  below: "#dcd6fa",
};
/**
 * The quiet geometry that the owner chose (level "m", 7 December 2026): a
 * low glow and a faint band, so the beam does not pull the eye from the page.
 */
const QUIET = {
  scale: 1.5,
  idle: 0.25,
  reach: 2,
  spread: 0.6,
  bloomOpacity: 0.75,
  innerOpacity: 0.8,
  strokeOpacity: 0.85,
  bandStrength: 1.2,
  brightness: 0.9,
} as const;
/**
 * The light that travels left and right: slow and dim while voice control
 * waits, faster and brighter while a command is transcribed.
 */
const SWEEP = {
  waiting: { processingDuration: 2.8, processingLevel: 0.3 },
  working: { processingDuration: 1.1, processingLevel: 0.45 },
} as const;
/**
 * A voice lifts the beam quickly, part of the way, and the glow under the
 * band shimmers with it.
 */
const VOICE = {
  attack: 0.12,
  release: 0.5,
  distortion: 0.8,
  distortionDetail: 2.3,
} as const;
const LEVEL_GAIN = 0.9;

export type EdgeBeamState = "off" | "waiting" | "hearing" | "working";

/**
 * A quiet glow on the bottom edge of the window, in the Kiji colours: the
 * voice-glow beam on a strip across the foot of the page. While `waiting`,
 * one dim light travels left and right; while `hearing`, the glow spikes up
 * a little with `level` and shimmers; while `working`, the light travels
 * faster. `off` fades it out and stops its frames. It is decoration and
 * takes no pointer.
 */
export function EdgeBeam(
  props: Readonly<{
    theme: "dark" | "light";
    state: EdgeBeamState;
    /** The voice level, 0 to 1, read on each frame while `hearing`. */
    level: () => number;
    className?: string;
  }>,
): React.ReactNode {
  const { level, state } = props;
  const voiceLevel = React.useMemo(() => () => level() * LEVEL_GAIN, [level]);
  const sweep = state === "working" ? SWEEP.working : SWEEP.waiting;
  return (
    <div
      className={joinClasses("edge-beam", props.className)}
      aria-hidden="true"
    >
      <VoiceBeam
        type="mobile"
        theme={props.theme}
        active={state !== "off"}
        level={state === "hearing" ? voiceLevel : 0}
        processing={state === "waiting" || state === "working"}
        {...sweep}
        borderRadius={0}
        colors={KIJI_COLORS}
        bandColors={KIJI_BAND}
        staticColors
        {...QUIET}
        {...VOICE}
      >
        <div className="edge-beam-host" />
      </VoiceBeam>
    </div>
  );
}
