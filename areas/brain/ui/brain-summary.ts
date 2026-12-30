import React from "react";

import {
  brainItemsToReview,
  parseBrainSummaryResponse,
  type BrainSummary,
} from "@kiji-kinetics/control-api";

import {
  controlRead,
  forgetWithControlReads,
} from "@kiji-kinetics/control/portal/control-client";
import { brainSummaryPath } from "@kiji-kinetics/control/portal/control-paths";

const summaries = new Map<string, BrainSummary>();
const listeners = new Set<() => void>();
const reads = new Map<string, { again: boolean; done: Promise<void> }>();

forgetWithControlReads(() => {
  summaries.clear();
  notify();
});

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type SummaryRead = (path: string) => Promise<unknown>;

async function readSummary(
  organisationId: string,
  read: SummaryRead,
): Promise<void> {
  try {
    summaries.set(
      organisationId,
      parseBrainSummaryResponse(await read(brainSummaryPath(organisationId))),
    );
  } catch {
    summaries.delete(organisationId);
  }
  notify();
}

export function refreshBrainSummary(
  organisationId: string,
  read: SummaryRead = controlRead,
): Promise<void> {
  const running = reads.get(organisationId);
  if (running !== undefined) {
    running.again = true;
    return running.done;
  }
  const state = { again: false, done: Promise.resolve() };
  state.done = (async (): Promise<void> => {
    do {
      state.again = false;
      await readSummary(organisationId, read);
    } while (state.again);
    reads.delete(organisationId);
  })();
  reads.set(organisationId, state);
  return state.done;
}

export function useBrainSummary(organisationId: string): BrainSummary | null {
  const snapshot = (): BrainSummary | null =>
    summaries.get(organisationId) ?? null;
  return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}

const REFRESH_MS = 300_000;

function watchBrainSummary(organisationId: string): () => void {
  void refreshBrainSummary(organisationId);
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible")
      void refreshBrainSummary(organisationId);
  }, REFRESH_MS);
  return () => window.clearInterval(timer);
}

export function useBrainItemsToReview(organisationId: string): number | null {
  React.useEffect(() => watchBrainSummary(organisationId), [organisationId]);
  const summary = useBrainSummary(organisationId);
  return summary === null ? null : brainItemsToReview(summary);
}
