import React from "react";
import { Button } from "./button";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";
import type { useLatestRead } from "./use-latest-read";

export function SettingsSection<Value>(
  props: Readonly<{
    title: string;
    loading: string;
    notLoaded: string;
    latest: ReturnType<typeof useLatestRead<Value>>;
    children: (value: Value) => React.ReactNode;
  }>,
): React.ReactElement {
  const { read, retry } = props.latest;
  const common = useMessages(COMMON_MESSAGES);
  const titleId = React.useId();
  return (
    <section className="portal-band" aria-labelledby={titleId}>
      <div className="section-heading">
        <h2 id={titleId}>{props.title}</h2>
      </div>
      {read.kind === "loading" ? (
        <p className="pantry-settings-muted" role="status">
          {props.loading}
        </p>
      ) : read.kind === "failed" ? (
        <p role="alert">
          {props.notLoaded}{" "}
          <Button onClick={() => void retry()}>{common.tryAgain}</Button>
        </p>
      ) : (
        props.children(read.value)
      )}
    </section>
  );
}
