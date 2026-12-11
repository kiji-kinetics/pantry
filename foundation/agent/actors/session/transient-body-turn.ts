import type { EmbeddedHarnessModelUsage } from "@kiji-kinetics/contracts";
import { assertNever } from "@kiji-kinetics/std";

import type { Result } from "@kiji-kinetics/kernel/result";
import {
  runTransientTurn,
  type TransientTeardownOutcome,
  type TransientTurnInput,
} from "../transient-turn";

export { createTransientHarnessSinks } from "../transient-turn";

/**
 * A transient turn whose result is the harness's final message: the body of
 * an email, or the JSON answer of a one-time read. The body bound is enforced
 * here rather than in the shared runner. Transcripts are not persisted;
 * teardown failure still supersedes the outcome. The error codes keep the
 * names of the Inbox, where this turn began.
 */

export type TransientBodyTurnError =
  | {
      readonly code: "transient_email_construction_failed";
      readonly detail: string;
      readonly modelUsage: null;
    }
  | {
      readonly code: "transient_email_turn_failed";
      readonly detail: string;
      readonly modelUsage: EmbeddedHarnessModelUsage | null;
    }
  | {
      readonly code: "transient_email_body_invalid";
      readonly modelUsage: EmbeddedHarnessModelUsage;
    }
  | {
      readonly code: "transient_email_cleanup_failed";
      readonly detail: string;
      readonly modelUsage: EmbeddedHarnessModelUsage | null;
    }
  | {
      readonly code: "transient_email_token_budget_exhausted";
      readonly modelUsage: EmbeddedHarnessModelUsage;
    };

export type TransientBodyTurnSuccess = {
  readonly body: string;
  readonly modelUsage: EmbeddedHarnessModelUsage;
};

export type TransientBodyTeardownOutcome = TransientTeardownOutcome;

type TransientEmailTurnInput = Omit<TransientTurnInput<string>, "complete"> & {
  readonly maxBodyChars: number;
};

export async function runTransientBodyTurn(
  input: TransientEmailTurnInput,
): Promise<Result<TransientBodyTurnSuccess, TransientBodyTurnError>> {
  const result = await runTransientTurn<string>({
    adapter: input.adapter,
    construction: input.construction,
    input: input.input,
    maxWallMs: input.maxWallMs,
    onTurnStarted: input.onTurnStarted,
    onTurnSettled: input.onTurnSettled,
    teardown: input.teardown,
    complete: validateTransientEmailBody.bind(null, input.maxBodyChars),
  });
  if (result.ok) {
    return {
      ok: true,
      value: { body: result.value.value, modelUsage: result.value.modelUsage },
    };
  }
  switch (result.error.code) {
    case "transient_turn_construction_failed":
      return {
        ok: false,
        error: {
          code: "transient_email_construction_failed",
          detail: result.error.detail,
          modelUsage: result.error.modelUsage,
        },
      };
    case "transient_turn_failed":
      return {
        ok: false,
        error: {
          code: "transient_email_turn_failed",
          detail: result.error.detail,
          modelUsage: result.error.modelUsage,
        },
      };
    case "transient_turn_output_invalid":
      return {
        ok: false,
        error: {
          code: "transient_email_body_invalid",
          modelUsage: result.error.modelUsage,
        },
      };
    case "transient_turn_cleanup_failed":
      return {
        ok: false,
        error: {
          code: "transient_email_cleanup_failed",
          detail: result.error.detail,
          modelUsage: result.error.modelUsage,
        },
      };
    case "transient_turn_token_budget_exhausted":
      return {
        ok: false,
        error: {
          code: "transient_email_token_budget_exhausted",
          modelUsage: result.error.modelUsage,
        },
      };
    default:
      return assertNever(result.error);
  }
}

function validateTransientEmailBody(
  maxBodyChars: number,
  finalMessage: string,
): Result<string, { readonly detail: string }> {
  if (finalMessage.length === 0 || finalMessage.length > maxBodyChars)
    return { ok: false, error: { detail: "body_invalid" } };
  return { ok: true, value: finalMessage };
}
