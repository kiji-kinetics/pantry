import * as React from "react";
import type { MailboxSetupPlan } from "@kiji-kinetics/control-api";

import type { MailboxSetupState } from "./model";

export type MailboxSetupControl = Readonly<{
  state: MailboxSetupState;
  reading: boolean;
  retry: () => void;
}>;

export type ReadMailboxSetup = (
  integrationAccountId: string,
) => Promise<MailboxSetupPlan>;

export function useMailboxSetup(
  read: ReadMailboxSetup,
  integrationAccountId: string | null,
  revision: string,
  settled: boolean,
): MailboxSetupControl {
  const [state, setState] = React.useState<MailboxSetupState>(
    integrationAccountId === null ? { kind: "absent" } : { kind: "loading" },
  );
  const [reading, setReading] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const latestRead = React.useRef(read);
  latestRead.current = read;
  React.useEffect(() => {
    if (integrationAccountId === null) {
      setState({ kind: "absent" });
      return;
    }
    if (!settled) return;
    let current = true;
    setState(keepReady);
    setReading(true);
    latestRead.current(integrationAccountId).then(
      (plan) => {
        if (!current) return;
        setState({ kind: "ready", plan });
        setReading(false);
      },
      () => {
        if (!current) return;
        setState({ kind: "failed" });
        setReading(false);
      },
    );
    return () => {
      current = false;
    };
  }, [integrationAccountId, revision, settled, attempt]);
  const retry = React.useCallback(() => setAttempt(next), []);
  return { state, reading, retry };
}

function keepReady(state: MailboxSetupState): MailboxSetupState {
  return state.kind === "ready" ? state : { kind: "loading" };
}

function next(attempt: number): number {
  return attempt + 1;
}
