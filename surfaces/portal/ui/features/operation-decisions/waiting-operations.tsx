import { useLatestRead } from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import React from "react";
import { OperationCard } from "./operation-card";
import { readWaitingOperations } from "./requests";

const MESSAGES = defineMessages({
  en: { title: "Waiting for your answer" },
  ja: { title: "あなたの回答待ち" },
});

export function WaitingOperations(
  props: Readonly<{
    organisationId: string;
    onCount: (cards: number) => void;
  }>,
): React.ReactNode {
  const { organisationId, onCount } = props;
  const text = useMessages(MESSAGES);
  const read = React.useCallback(
    (signal: AbortSignal) => readWaitingOperations(organisationId, signal),
    [organisationId],
  );
  const { read: latest, reload } = useLatestRead(read);
  const count = latest.kind === "ready" ? latest.value.length : 0;
  React.useEffect(() => onCount(count), [onCount, count]);
  if (latest.kind !== "ready" || count === 0) return null;
  return (
    <section className="waiting-operations" aria-label={text.title}>
      {latest.value.map((operation) => (
        <OperationCard
          key={operation.id}
          organisationId={organisationId}
          card={{
            ...operation,
            state: "waiting",
            mayDecide: true,
            refusal: null,
          }}
          onAnswered={async () => reload()}
        />
      ))}
    </section>
  );
}
