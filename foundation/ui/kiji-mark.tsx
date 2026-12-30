import React from "react";
import { joinClasses } from "./class-name";
import { KIJI_MARK } from "./kiji-mark-paths";

export type KijiMarkProps = {
  label?: string;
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

export function KijiMark(props: KijiMarkProps): React.ReactNode {
  return (
    <Frame viewBox={KIJI_MARK.markViewBox} {...props}>
      <path d={KIJI_MARK.path} fill="currentColor" />
    </Frame>
  );
}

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
