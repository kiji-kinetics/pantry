import type {
  Layout,
  PanelFact,
} from "@kiji-kinetics/control-api/portal/touchscreen";

function noFileDescriptor() {
  return 8;
}

export function createGuition(module: WebAssembly.Module) {
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      fd_close: noFileDescriptor,
      fd_write: noFileDescriptor,
    },
  });
  const { _initialize, init, input, render, labels, memory } = instance.exports;
  if (
    !(memory instanceof WebAssembly.Memory) ||
    typeof _initialize !== "function" ||
    typeof init !== "function" ||
    typeof input !== "function" ||
    typeof render !== "function" ||
    typeof labels !== "function"
  )
    throw new Error("Invalid Guition renderer");
  _initialize();
  init();
  return { input, render, labels, memory };
}

export type Renderer = ReturnType<typeof createGuition>;

export function renderGuition(
  api: Renderer,
  feed: Readonly<{
    name: string;
    revision: number;
    widgets: Layout;
    facts: readonly PanelFact[];
  }>,
  now: number,
) {
  const data = new TextEncoder().encode(JSON.stringify(feed));
  const address = api.input(data.length);
  if (!address) throw new Error("Preview memory unavailable");
  new Uint8Array(api.memory.buffer, address, data.length).set(data);
  return api.render(address, data.length, Math.floor(now / 1000));
}
