import { Type } from "typebox";
import { isPaymentWindow } from "../../payments-read";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";

/** The window of a read of payments or sales: two instants, the start first. */
export const windowInput = Type.Object(
  {
    start: Type.String({
      description:
        "The start of the window, inclusive, as an ISO 8601 timestamp.",
    }),
    end: Type.String({
      description:
        "The end of the window, exclusive, as an ISO 8601 timestamp.",
    }),
  },
  { additionalProperties: false },
);

/**
 * The window of a call as two UTC instants. A window that the read does not
 * take is refused in words that the model can act on, with the name of the
 * tool.
 */
export function decodeWindow(
  tool: string,
  input: Readonly<{ start: string; end: string }>,
): Readonly<{ start: string; end: string }> {
  const start = Date.parse(input.start);
  const end = Date.parse(input.end);
  if (!isPaymentWindow(start, end)) {
    throw new ProposalArgumentError(
      `${tool} needs a start and an end as ISO 8601 timestamps, with the start first and a window of at most 32 days. Nothing was read. Ask the person for the period if you do not know it.`,
    );
  }
  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
  };
}
