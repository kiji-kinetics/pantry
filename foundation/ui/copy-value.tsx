import React from "react";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import "./copy-value.css";

/**
 * A text that the person takes to another app, such as an address or a
 * command, with its copy button. A browser that refuses the clipboard leaves
 * the text to select by hand.
 */
export function CopyValue(
  props: Readonly<{
    value: string;
    /** `code`: a command, in the font of a terminal. */
    kind?: "code";
  }>,
): React.ReactNode {
  const messages = useMessages(COMMON_MESSAGES);
  const [copied, setCopied] = React.useState<"no" | "yes" | "failed">("no");
  const copy = (): Promise<void> =>
    navigator.clipboard.writeText(props.value).then(
      () => setCopied("yes"),
      () => setCopied("failed"),
    );
  return (
    <div className="pantry-copy-value" data-kind={props.kind}>
      <code>{props.value}</code>
      <Button variant="secondary" onClick={() => void copy()}>
        {copied === "yes" ? messages.copied : messages.copy}
      </Button>
      {copied === "failed" ? (
        <p className="error-text" role="status">
          {messages.copyByHand}
        </p>
      ) : null}
    </div>
  );
}
