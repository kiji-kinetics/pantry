// The Worker `pantry-ledger` (Plan 110). It sends each request of a set of
// books to the books object, which checks the token and answers. It knows no
// app: Pantry is one app that uses it.
import { parseLedgerRoute } from "@kiji-kinetics/ledger-contracts";

import { json, type LedgerEnv } from "./books-object.ts";

/** @public workerd reads the class of the books object. */
export { LedgerBooksDO } from "./books-object.ts";

/** @public workerd reads the fetch handler of the Worker. */
export default {
  async fetch(request: Request, env: LedgerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return json(200, { ok: true });
    const route = parseLedgerRoute(request.method, url.pathname);
    if (route === undefined)
      return json(404, { code: "request_invalid", message: "No such route" });
    const books = env.LEDGER_BOOKS.get(
      env.LEDGER_BOOKS.idFromName(route.booksId),
    );
    return books.fetch(request);
  },
} satisfies ExportedHandler<LedgerEnv>;
