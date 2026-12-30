import React from "react";
import "./dot-cloud.css";

type DotCloudProps = {
  placement: "corners" | "lower-right" | "panel";
  strength?: number;
};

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
