import React from "react";
import type { MarginSummary } from "@kiji-kinetics/bakery-model/bakery-margins";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import "./robot-limits.css";

const LIMITS_TEXT = defineMessages({
  en: {
    notMeasured: "Not measured",
    speedMargin: (joint: string) => `Least speed margin: ${joint} at `,
    noRatedSpeed: (peak: string) => `${peak} rad/s (no rated value)`,
    ofRated: (share: string, peak: string, rated: string) =>
      `${share} of its rated speed (${peak} of ${rated} rad/s)`,
    torqueLimit: "At a torque limit: ",
    never: "never",
    clamp: (joint: string, ms: number, nm: number) =>
      `${joint}, ${ms} ms at ${nm} N·m`,
    noRatedTorque: (nm: number) =>
      ` (no rated torque; the ${nm} N·m limit is a simulation value)`,
    deepestContact: (mm: string) => `Deepest contact: ${mm} mm`,
    gripSlip: (mm: string) => `· Grip slip: ${mm} mm`,
    within: "Within the robot's limits.",
  },
  ja: {
    notMeasured: "未測定",
    speedMargin: (joint) => `速度の余裕が最小: ${joint}、`,
    noRatedSpeed: (peak) => `${peak} rad/s (定格値なし)`,
    ofRated: (share, peak, rated) =>
      `定格速度の${share} (${rated} rad/s のうち ${peak})`,
    torqueLimit: "トルクの限界: ",
    never: "なし",
    clamp: (joint, ms, nm) => `${joint}、${nm} N·m で ${ms} ms`,
    noRatedTorque: (nm) =>
      ` (定格トルクなし。${nm} N·m の限界はシミュレーションの値です)`,
    deepestContact: (mm) => `最も深い接触: ${mm} mm`,
    gripSlip: (mm) => `· グリップのすべり: ${mm} mm`,
    within: "ロボットの限界内です。",
  },
});

/**
 * One operation's margins against the robot's rated limits (Refactor 16,
 * step 7): the joint with the least speed margin, the longest time at a
 * torque limit, the deepest contact, the grip slip, and one line for each
 * warning or failure. An older engine measured nothing.
 */
export function RobotLimits(
  props: Readonly<{ margins: MarginSummary }>,
): React.ReactNode {
  const margins = props.margins;
  const text = useMessages(LIMITS_TEXT);
  if (margins.kind === "not-measured")
    return <span className="robot-limits-muted">{text.notMeasured}</span>;
  const joint = margins.tightestJoint;
  const clamp = margins.longestClamp;
  return (
    <div className="robot-limits" data-verdict={margins.verdict}>
      <p>
        {text.speedMargin(joint.joint)}
        {joint.ratedSpeedRadS === null
          ? text.noRatedSpeed(joint.peakSpeedRadS.toFixed(2))
          : text.ofRated(
              percent(joint.peakSpeedRadS / joint.ratedSpeedRadS),
              joint.peakSpeedRadS.toFixed(2),
              joint.ratedSpeedRadS.toFixed(2),
            )}
      </p>
      <p>
        {text.torqueLimit}
        {clamp.seconds === 0
          ? text.never
          : text.clamp(
              clamp.joint,
              Math.round(clamp.seconds * 1000),
              Math.round(clamp.clampNm),
            )}
        {clamp.ratedTorqueNm === null &&
          text.noRatedTorque(Math.round(clamp.clampNm))}
      </p>
      <p>
        {text.deepestContact(millimetres(margins.peakPenetrationM))}
        {margins.deepestContact !== null &&
          ` (${margins.deepestContact.join(" on ")})`}{" "}
        {text.gripSlip(millimetres(margins.peakSlipM))}
      </p>
      {margins.lines.length === 0 ? (
        <p className="robot-limits-verdict">{text.within}</p>
      ) : (
        margins.lines.map(verdictLine)
      )}
    </div>
  );
}

function verdictLine(line: string): React.ReactNode {
  return (
    <p key={line} className="robot-limits-verdict">
      {line}
    </p>
  );
}

function percent(share: number): string {
  return `${Math.round(share * 100)} %`;
}

function millimetres(metres: number): string {
  return (metres * 1000).toFixed(1);
}
