import React from "react";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import "./copy-value.css";

export function CopyValue(
  props: Readonly<{
    value: string;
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
