// The test Worker of the ledger engine: the production Worker, and one route
// that runs a statement on the SQLite of a set of books with the operator
// token. A journey uses it only to prove that the triggers refuse a change of
// a posted row. No deployment builds this file.
import {
  LedgerBooksDO as ProductionBooksDO,
  json,
  type LedgerEnv,
} from "../../src/books-object.ts";
import production from "../../src/worker.ts";
import { sameSecret, bearerToken } from "../../src/access.ts";

const SQL_ROUTE = /^\/__test\/books\/([a-z0-9][a-z0-9_.-]{0,63})\/sql$/u;

/** @public workerd reads the class of the books object. */
export class LedgerBooksDO extends ProductionBooksDO {
  override async fetch(request: Request): Promise<Response> {
    if (!SQL_ROUTE.test(new URL(request.url).pathname))
      return super.fetch(request);
    const { statement } = (await request.json()) as { statement: string };
    try {
      const rows = this.ctx.storage.sql.exec(statement).toArray();
      return json(200, { ok: true, rows });
    } catch (error) {
      return json(200, { ok: false, error: String(error) });
    }
  }
}

/** @public workerd reads the fetch handler of the Worker. */
export default {
  async fetch(request: Request, env: LedgerEnv): Promise<Response> {
    const match = SQL_ROUTE.exec(new URL(request.url).pathname);
    if (match === null) return production.fetch(request, env);
    const token = bearerToken(request);
    if (token === undefined || !sameSecret(token, env.LEDGER_SERVICE_TOKEN))
      return json(401, { code: "unauthorized", message: "Operator only" });
    return env.LEDGER_BOOKS.get(env.LEDGER_BOOKS.idFromName(match[1]!)).fetch(
      request,
    );
  },
} satisfies ExportedHandler<LedgerEnv>;
