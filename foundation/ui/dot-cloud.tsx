import React from "react";
import "./dot-cloud.css";

type DotCloudProps = {
  /* corners: two clouds, at the lower left and the upper right.
     lower-right: one cloud on a wide page.
     panel: one cloud in the lower right of a narrow panel. */
  placement: "corners" | "lower-right" | "panel";
  /* How dark the dots are, from 0 to 1. A panel that people see all day takes
     a low value. */
  strength?: number;
};

/* The theme's dot texture behind the content of its positioned parent. The
   parent sets `position` and `isolation: isolate`. The dots stay on their
   grid, and a slow wave darkens them in turn, as wind moves over a field of
   grain. Reduced motion holds the wave still. A theme with no texture draws
   nothing. */
export function DotCloud({
  placement,
  strength = 1,
}: DotCloudProps): React.ReactNode {
  return (
    <div
      className="dot-cloud"
      data-placement={placement}
      style={{ opacity: strength }}
      aria-hidden
    >
      <i />
      <i />
      <i />
    </div>
  );
}
