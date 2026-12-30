import React from "react";
import { joinClasses } from "./class-name";
import "./kiji-arrow.css";

export function KijiArrow(
  props: Readonly<{ size?: number; className?: string }>,
): React.ReactNode {
  const size = props.size ?? 12;
  return (
    <svg
      className={joinClasses("kiji-arrow", props.className)}
      width={size}
      height={size}
      viewBox="0 0 10 10"
      aria-hidden="true"
      focusable="false"
    >
      <path className="kiji-arrow-line" d="M0 5h7" />
      <path className="kiji-arrow-tip" d="M1 1l4 4-4 4" />
    </svg>
  );
}
