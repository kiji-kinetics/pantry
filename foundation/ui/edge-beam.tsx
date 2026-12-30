import React from "react";
import { VoiceBeam } from "voice-glow";
import { joinClasses } from "./class-name";
import "./edge-beam.css";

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
const SWEEP = {
  waiting: { processingDuration: 2.8, processingLevel: 0.3 },
  working: { processingDuration: 1.1, processingLevel: 0.45 },
} as const;
const VOICE = {
  attack: 0.12,
  release: 0.5,
  distortion: 0.8,
  distortionDetail: 2.3,
} as const;
const LEVEL_GAIN = 0.9;

export type EdgeBeamState = "off" | "waiting" | "hearing" | "working";

export function EdgeBeam(
  props: Readonly<{
    theme: "dark" | "light";
    state: EdgeBeamState;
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
