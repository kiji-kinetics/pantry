import React from "react";
import { joinClasses } from "./class-name";
import "./kiji-arrow.css";

/**
 * The Kiji arrow, the hover arrow of the Kiji and Seams sites. At rest it is
 * a chevron. When its link or button has the pointer or the keyboard focus,
 * a line draws in behind the chevron and the chevron moves right. Put it
 * inside the `a` or `button` that it belongs to; it is only decoration.
 */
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
