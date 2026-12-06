import React from "react";
import { joinClasses } from "./class-name";
import { KIJI_MARK } from "./kiji-mark-paths";

export type KijiMarkProps = {
  /** The accessible name. Without one, the mark is decoration. */
  label?: string;
  /** The width and the height in pixels. Without one, CSS sets the size. */
  size?: number;
  className?: string;
};

function Frame({
  viewBox,
  label,
  size,
  className,
  children,
}: KijiMarkProps & {
  viewBox: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <svg
      className={joinClasses("kiji-mark", className)}
      viewBox={viewBox}
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {children}
    </svg>
  );
}

/**
 * The Kiji mark, the turned キ, on a transparent ground. It takes the colour
 * of the text, so it reads on a light surface and on a dark surface.
 */
export function KijiMark(props: KijiMarkProps): React.ReactNode {
  return (
    <Frame viewBox={KIJI_MARK.markViewBox} {...props}>
      <path d={KIJI_MARK.path} fill="currentColor" />
    </Frame>
  );
}

/**
 * The Kiji mark in white on its black tile. The tile carries its own ground,
 * so the icon reads on a light surface and on a dark surface.
 */
export function KijiIcon(props: KijiMarkProps): React.ReactNode {
  return (
    <Frame viewBox={KIJI_MARK.iconViewBox} {...props}>
      <rect
        width={KIJI_MARK.box}
        height={KIJI_MARK.box}
        rx={KIJI_MARK.iconRadius}
        fill={KIJI_MARK.colours.ink}
      />
      <path
        transform={KIJI_MARK.iconTransform}
        d={KIJI_MARK.path}
        fill={KIJI_MARK.colours.paper}
      />
    </Frame>
  );
}
