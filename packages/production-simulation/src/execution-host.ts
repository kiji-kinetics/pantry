import { HOST_PROTOCOL_VERSION } from "./execution-bundle.ts";
import type { ExecutionHost, HostReply } from "./host-protocol.ts";
import { EMPTY_SESSION, sessionStep, type Session } from "./host-session.ts";
import type { CellTransport } from "./native/cell-adapter.ts";

export * from "./host-protocol.ts";
export type { Fault, Session } from "./host-session.ts";

export function createExecutionHost(transport: CellTransport): ExecutionHost {
  let session: Session = EMPTY_SESSION;
  let last: Promise<unknown> = Promise.resolve();

  async function next(request: unknown): Promise<HostReply> {
    const step = await sessionStep(transport, session, request);
    session = step.session;
    return step.reply;
  }

  return {
    protocolVersion: HOST_PROTOCOL_VERSION,
    handle(request) {
      const reply = last.then(next.bind(null, request));
      last = reply;
      return reply;
    },
  };
}
