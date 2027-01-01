import { formatClockTime } from "@kiji-kinetics/ui/formatting";
import { Button, useNow } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import React from "react";
import { KITCHEN_MODE_MESSAGES } from "./kitchen-mode-messages";

export function Header(
  props: Readonly<{ status: string; close: (() => void) | null }>,
): React.ReactNode {
  const text = useMessages(KITCHEN_MODE_MESSAGES);
  const now = useNow(15_000);
  return (
    <header className="kitchen-mode-header">
      <span className="kitchen-mode-status" role="status">
        {props.status}
      </span>
      <time className="kitchen-mode-clock">{formatClockTime(now)}</time>
      {props.close === null ? null : (
        <Button onClick={props.close}>{text.exit}</Button>
      )}
    </header>
  );
}
