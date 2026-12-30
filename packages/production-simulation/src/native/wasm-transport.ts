import { parseJson } from "@kiji-kinetics/std";
import type { CellTransport } from "./cell-adapter.ts";

export type CellModule = Readonly<{
  HEAPU8: Uint8Array;
  _bakery_alloc(length: number): number;
  _bakery_free(pointer: number, length: number): void;
  _bakery_cell_command(pointer: number, length: number): number;
  _bakery_response_pointer(): number;
  _bakery_response_length(): number;
}>;

export type TextCodec = Readonly<{
  encode(text: string): Uint8Array;
  decode(bytes: Uint8Array): string;
}>;

export type TextCellTransport = Readonly<{
  exchange(command: string): Promise<string>;
}>;

export function exchangeNow(
  module: CellModule,
  codec: TextCodec,
  command: string,
): string {
  const bytes = codec.encode(command);
  const pointer = module._bakery_alloc(bytes.length);
  module.HEAPU8.set(bytes, pointer);
  const code = module._bakery_cell_command(pointer, bytes.length);
  module._bakery_free(pointer, bytes.length);
  const start = module._bakery_response_pointer();
  const text = codec.decode(
    module.HEAPU8.subarray(start, start + module._bakery_response_length()),
  );
  if (code !== 0) throw new Error(text);
  return text;
}

export function wasmTextTransport(
  module: CellModule,
  codec: TextCodec,
): TextCellTransport {
  return {
    async exchange(command) {
      return exchangeNow(module, codec, command);
    },
  };
}

export function parsedTransport(transport: TextCellTransport): CellTransport {
  return {
    async send(command) {
      return parseJson(await transport.exchange(JSON.stringify(command)));
    },
  };
}

export function wasmTransport(
  module: CellModule,
  codec: TextCodec,
): CellTransport {
  return parsedTransport(wasmTextTransport(module, codec));
}
