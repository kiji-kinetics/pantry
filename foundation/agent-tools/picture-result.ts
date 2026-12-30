import type { AuthorizedHarnessToolResult } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";

export type ToolPicture = Readonly<{
  mimeType: "image/jpeg" | "image/png";
  data: string;
}>;

export class PicturedValue {
  constructor(
    readonly value: unknown,
    readonly pictures: readonly ToolPicture[],
  ) {}
}

type ReadResult = Variant<AuthorizedHarnessToolResult, "read">;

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
