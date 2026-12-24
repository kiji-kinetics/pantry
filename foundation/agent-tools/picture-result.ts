import type { AuthorizedHarnessToolResult } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";

/** One picture for the model: its bytes in base64. */
export type ToolPicture = Readonly<{
  mimeType: "image/jpeg" | "image/png";
  data: string;
}>;

/**
 * What the handler of a read returns to show the model pictures. The value is
 * the text of the answer, as for any other tool.
 */
export class PicturedValue {
  constructor(
    readonly value: unknown,
    readonly pictures: readonly ToolPicture[],
  ) {}
}

type ReadResult = Variant<AuthorizedHarnessToolResult, "read">;

/**
 * The result of such a read. The digest and the accepted history cover the
 * text only: a later run of the conversation that starts from the history has
 * no picture, and the agent calls the tool again to see one.
 */
export class PictureToolResult {
  readonly kind = "read";
  readonly output: ReadResult["output"];
  readonly authority: ReadResult["authority"];
  readonly status: ReadResult["status"];

  constructor(
    result: ReadResult,
    readonly pictures: readonly ToolPicture[],
  ) {
    this.output = result.output;
    this.authority = result.authority;
    this.status = result.status;
  }
}
