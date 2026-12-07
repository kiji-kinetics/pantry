import React from "react";
import { VoiceBeam, type VoiceBeamLevel } from "voice-glow";

/**
 * The lobes of the beam, centre first: apricot, then lavender, the two
 * accents of the Kiji brand.
 */
const KIJI_BEAM_COLORS = ["#f0a877", "#b9aef2", "#f2c3a2", "#dcd6fa"];
/** The bright line on the edge: an apricot ridge with lavender fringes. */
const KIJI_BAND_COLORS = {
  core: "#f0a877",
  above: "#f2c3a2",
  mid: "#b9aef2",
  below: "#dcd6fa",
};

/**
 * The sound beam in the Kiji colours: a glow on the bottom edge of its
 * child. It breathes while `level` is 0, rises with the level of a voice,
 * and one light crosses it while `processing`. `pill` fits a small button;
 * the default fits a card. Decorative: the child says the state in words.
 */
export function KijiBeam(
  props: Readonly<{
    type?: "default" | "pill";
    theme: "dark" | "light";
    /** 0 to 1, or a getter that the beam reads on each frame. */
    level: VoiceBeamLevel;
    processing: boolean;
    /** False fades the beam out. */
    active: boolean;
    className?: string;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <VoiceBeam
      type={props.type}
      theme={props.theme}
      level={props.level}
      processing={props.processing}
      active={props.active}
      colors={KIJI_BEAM_COLORS}
      bandColors={KIJI_BAND_COLORS}
      // The colours stay the brand's: no drift through other hues.
      staticColors
      className={props.className}
    >
      {props.children}
    </VoiceBeam>
  );
}
