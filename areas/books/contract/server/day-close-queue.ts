// The queue message of Books (Plan 110 phase 2): a day that the shop closed.
// The commerce feed drain puts the close id on the event queue and moves its
// cursor on; it does not wait for the ledger engine. The queue consumer of
// the webhook surface gives the message to Books through the intake port,
// which the Worker registers (`worker-ports.ts`). This file holds the type,
// its constructor, its parser and the port.
import type { Env } from "@kiji-kinetics/kernel/env";
import type { JsonObject } from "@kiji-kinetics/kernel/http";
import type { OrganisationId, RequestId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import {
  readOrganisationQueueEnvelope,
  readRequiredString,
  type IngressQueueMessageError,
} from "@kiji-kinetics/kernel/queue-fields";
import type { Result } from "@kiji-kinetics/kernel/result";

export const BOOKS_DAY_CLOSE_MESSAGE_TYPE = "books.day_close.v1";

export type BooksDayCloseQueueMessage = Readonly<{
  type: typeof BOOKS_DAY_CLOSE_MESSAGE_TYPE;
  requestId: RequestId;
  receivedAt: number;
  organisationId: OrganisationId;
  /** The close of the commerce engine. */
  closeId: string;
}>;

export function createBooksDayCloseQueueMessage(
  input: Omit<BooksDayCloseQueueMessage, "type">,
): BooksDayCloseQueueMessage {
  return { type: BOOKS_DAY_CLOSE_MESSAGE_TYPE, ...input };
}

export function parseBooksDayCloseQueuePayload(
  body: JsonObject,
): Result<BooksDayCloseQueueMessage, IngressQueueMessageError> {
  const envelope = readOrganisationQueueEnvelope(body);
  if (!envelope.ok) return envelope;
  const closeId = readRequiredString(body, "closeId");
  if (!closeId.ok) return closeId;
  return {
    ok: true,
    value: {
      type: BOOKS_DAY_CLOSE_MESSAGE_TYPE,
      ...envelope.value,
      closeId: closeId.value,
    },
  };
}

/**
 * The intake of a closed day. `done` when the day is in the books, waits for
 * a person, or has nothing to post; `retry` when an engine did not answer.
 */
export type BooksDayCloseIntake = Readonly<{
  postClosedDay(
    input: Readonly<{ env: Env; message: BooksDayCloseQueueMessage }>,
  ): Promise<
    | Readonly<{ kind: "done"; outcome: "posted" | "waiting" | "skipped" }>
    | Readonly<{ kind: "retry"; code: string }>
  >;
}>;

export const booksDayCloseIntake = definePort<BooksDayCloseIntake>(
  "books_day_close_intake",
);
