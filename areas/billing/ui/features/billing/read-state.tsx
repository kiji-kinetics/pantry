import React from "react";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

/** A card of the Billing page while its read runs, or after it failed. */
export function ReadState(
  props: Readonly<{
    kind: "loading" | "failed";
    loading: string;
    failed: string;
    retry: () => unknown;
  }>,
): React.ReactNode {
  const { tryAgain } = useMessages(COMMON_MESSAGES);
  return props.kind === "loading" ? (
    <p className="pantry-settings-muted" role="status">
      {props.loading}
    </p>
  ) : (
    <p role="alert">
      {props.failed}{" "}
      <Button onClick={() => void props.retry()}>{tryAgain}</Button>
    </p>
  );
}
