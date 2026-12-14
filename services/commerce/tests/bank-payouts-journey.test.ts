// The money that reaches a café's bank from Square, on a fake that only
// answers calls. The café reads a window: each payout has its amount, its day
// at the bank and the first and last sale that it pays out; a refund or a fee
// does not move those, and a payout that Square sent before the window counts
// by its arrival. A second read asks for the sales no more, and shows that the
// bank returned a payout. Square goes down: the kept payouts stay and the page
// can say so. Square refuses a connection without the permission, and a sales
// read that fails is read on the next read. The second journey reads every
// entry of a payout once, page by page, and keeps a sum for each type (Plan
// 110 phase 3): charges, refunds, fees, a chargeback held and given back, a
// payout below zero and a type that the books do not know. Set
// BANK_PAYOUTS_ARTIFACT_DIR to keep the evidence; it repeats byte for byte.
import { expect, it } from "vitest";

import {
  BASE_URL,
  NOW,
  SERVICE_TOKEN,
  installApp,
  merchantId,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";

const LOCATION = "LCAFEFRONT";
const SELLER = "MLCAFESELLER";
const OAUTH = { clientId: "sq0idp-cafe-app", clientSecret: "sq0csp-secret" };
const DAY = 86_400_000;
const START = Date.parse(NOW);

const at = (days: number): number => START + days * DAY;
const iso = (days: number): string => new Date(at(days)).toISOString();
const date = (days: number): string => iso(days).slice(0, 10);

type Backend = Awaited<ReturnType<typeof startBackend>>;

it(
  "shows each payout's sales and its day at the bank, and keeps them when Square stops answering",
  { timeout: 60_000 },
  async () => {
    const square = new SquareBank();
    const backend = await startBackend({
      now: () => NOW,
      square: { fetch: square.fetch, oauth: OAUTH },
    });
    const evidence: Evidence = { clock: NOW, merchantId };
    try {
      await connect(backend);
      const window = `start=${date(-20)}&end=${date(1)}`;
      const read = async (query = window): Promise<Read> =>
        readPayouts(backend, SERVICE_TOKEN, query);

      // 1. An app may read this with orders:read only, and a window is of days.
      const catalogKey = await installApp(backend.admin, "catalog_reader", [
        "catalog:read",
      ]);
      const ordersKey = await installApp(backend.admin, "orders_reader", [
        "orders:read",
      ]);
      const refused = await readPayouts(backend, catalogKey, window);
      const notDays = await read(`start=${iso(-20)}&end=${iso(1)}`);
      const backwards = await read(`start=${date(1)}&end=${date(-20)}`);
      expect({
        refused: refused.status,
        notDays: notDays.status,
        backwards: backwards.status,
      }).toEqual({ refused: 403, notDays: 422, backwards: 422 });
      expect(square.payoutReads).toBe(0);

      // 2. The window's payouts, the latest day at the bank first.
      const first = await readPayouts(backend, ordersKey, window);
      expect(first.status).toBe(200);
      expect(first.body.sources).toEqual([
        { provider: "square", state: "read" },
      ]);
      expect(first.body.truncated).toBe(false);
      expect(first.body.payouts).toEqual([
        {
          provider: "square",
          payoutId: "sq_taken_back",
          amount: { amountMinor: -1_030, currency: "JPY" },
          status: "arrived",
          arrivalDate: date(-7),
          sentAt: iso(-8),
          sales: null,
        },
        {
          provider: "square",
          payoutId: "sq_week",
          amount: { amountMinor: 45_000, currency: "JPY" },
          status: "arrived",
          arrivalDate: date(-8),
          sentAt: iso(-9),
          // The fee before these sales and the refund after them do not count.
          sales: { from: iso(-10), to: iso(-9.5) },
        },
        {
          provider: "square",
          payoutId: "sq_before_the_window",
          amount: { amountMinor: 12_000, currency: "JPY" },
          status: "arrived",
          arrivalDate: date(-19),
          sentAt: iso(-21),
          sales: { from: iso(-23), to: iso(-22) },
        },
      ]);
      evidence.firstRead = first.body;

      // 3. A second read asks for no sales again. The bank returned a payout.
      square.status("sq_week", "FAILED");
      const salesReads = square.salesReads;
      const second = await read();
      expect(square.salesReads - salesReads).toBe(0);
      expect(
        second.body.payouts.find((payout) => payout.payoutId === "sq_week"),
      ).toMatchObject({
        status: "failed",
        sales: { from: iso(-10), to: iso(-9.5) },
      });
      evidence.returnedPayout = { status: "failed", salesReadsAgain: 0 };

      // 4. Square stops answering. Its kept payouts stay, and the read says so.
      square.down = true;
      const outage = await read();
      square.down = false;
      expect(outage.status).toBe(200);
      expect(outage.body.sources).toEqual([
        { provider: "square", state: "unavailable" },
      ]);
      expect(outage.body.payouts.map((payout) => payout.payoutId)).toEqual(
        first.body.payouts.map((payout) => payout.payoutId),
      );
      evidence.squareDown = outage.body.sources;

      // 5. A connection without PAYOUTS_READ: the exact state that the page needs.
      square.scope = false;
      const noScope = await read();
      square.scope = true;
      expect(noScope.body.sources).toEqual([
        { provider: "square", state: "scope_missing" },
      ]);
      expect(noScope.body.payouts).toHaveLength(first.body.payouts.length);
      evidence.squareWithoutPermission = noScope.body.sources;

      // 6. A sales read that fails leaves the payout without sales until the
      //    next read finds them. A later read does not hold this payout twice.
      square.add({
        id: "sq_new",
        amount: 9_900,
        status: "PAID",
        arrivalDay: -1,
        createdDay: -2,
        entries: [
          { type: "CHARGE", day: -4 },
          { type: "CHARGE", day: -3 },
        ],
      });
      square.salesDown = true;
      const during = await read();
      square.salesDown = false;
      const after = await read();
      expect(
        during.body.payouts.find((payout) => payout.payoutId === "sq_new")
          ?.sales,
      ).toBeNull();
      expect(
        after.body.payouts.filter((payout) => payout.payoutId === "sq_new"),
      ).toMatchObject([{ sales: { from: iso(-4), to: iso(-3) } }]);
      evidence.lateSales = {
        during: null,
        after: { from: iso(-4), to: iso(-3) },
      };

      writeEvidence("BANK_PAYOUTS_ARTIFACT_DIR", "bank-payouts", evidence);
    } finally {
      backend.close();
    }
  },
);

type Payout = Readonly<{
  payoutId: string;
  entries?: readonly Readonly<{ netMinor: number }>[];
  [key: string]: unknown;
}>;
type Read = Readonly<{
  status: number;
  body: Readonly<{
    sources: readonly unknown[];
    truncated: boolean;
    payouts: readonly Payout[];
  }>;
}>;

it(
  "reads every entry of a payout once and keeps a sum for each entry type",
  { timeout: 60_000 },
  async () => {
    const square = new SquareBank([
      {
        id: "sq_mixed",
        // 9,675 + 4,837 − 1,935 − 100 − 5,000 + 5,000
        amount: 12_477,
        status: "PAID",
        arrivalDay: -2,
        createdDay: -3,
        entries: [
          { type: "CHARGE", day: -5, gross: 10_000, fee: 325 },
          { type: "OPEN_DISPUTE", day: -4.9, gross: -5_000, fee: 0 },
          { type: "CHARGE", day: -4.5, gross: 5_000, fee: 163 },
          { type: "REFUND", day: -4.2, gross: -2_000, fee: -65 },
          { type: "FEE", day: -4.1, gross: -100, fee: 0 },
          { type: "DISPUTE", day: -4, gross: 5_000, fee: 0 },
        ],
      },
      {
        id: "sq_below_zero",
        // 967 − 2,903: Square takes money back from the bank.
        amount: -1_936,
        status: "PAID",
        arrivalDay: -3,
        createdDay: -4,
        entries: [
          { type: "REFUND", day: -6, gross: -3_000, fee: -97 },
          { type: "CHARGE", day: -5.5, gross: 1_000, fee: 33 },
        ],
      },
      {
        id: "sq_unknown_type",
        amount: 1_435,
        status: "PAID",
        arrivalDay: -1,
        createdDay: -2,
        entries: [
          { type: "CHARGE", day: -3, gross: 2_000, fee: 65 },
          { type: "SQUARE_CAPITAL_PAYMENT", day: -2.5, gross: -500, fee: 0 },
        ],
      },
    ]);
    const backend = await startBackend({
      now: () => NOW,
      square: { fetch: square.fetch, oauth: OAUTH },
    });
    try {
      await connect(backend);
      const window = `start=${date(-10)}&end=${date(1)}`;
      const first = await readPayouts(
        backend,
        SERVICE_TOKEN,
        `${window}&entries=1`,
      );
      expect(first.status).toBe(200);
      // Six entries in pages of two: three calls for the first payout.
      expect(square.salesReads).toBe(3 + 1 + 1);
      const byId = (id: string) =>
        first.body.payouts.find((payout) => payout.payoutId === id);
      expect(byId("sq_mixed")).toMatchObject({
        amount: { amountMinor: 12_477, currency: "JPY" },
        sales: { from: iso(-5), to: iso(-4.5) },
        entries: [
          sum("charge", "CHARGE", 2, 15_000, 488),
          sum("dispute", "DISPUTE", 1, 5_000, 0),
          sum("fee", "FEE", 1, -100, 0),
          sum("dispute", "OPEN_DISPUTE", 1, -5_000, 0),
          sum("refund", "REFUND", 1, -2_000, -65),
        ],
      });
      expect(byId("sq_below_zero")).toMatchObject({
        amount: { amountMinor: -1_936, currency: "JPY" },
        entries: [
          sum("charge", "CHARGE", 1, 1_000, 33),
          sum("refund", "REFUND", 1, -3_000, -97),
        ],
      });
      expect(byId("sq_unknown_type")).toMatchObject({
        entries: [
          sum("charge", "CHARGE", 1, 2_000, 65),
          sum("other", "SQUARE_CAPITAL_PAYMENT", 1, -500, 0),
        ],
      });
      // The nets of each payout add up to its amount.
      for (const payout of first.body.payouts)
        expect(
          (payout.entries ?? []).reduce(
            (total, each) => total + each.netMinor,
            0,
          ),
        ).toBe((payout.amount as { amountMinor: number }).amountMinor);

      // A second read reads no entry again, and a reader that does not ask
      // for the entries gets none.
      const reads = square.salesReads;
      const again = await readPayouts(
        backend,
        SERVICE_TOKEN,
        `${window}&entries=1`,
      );
      const plain = await readPayouts(backend, SERVICE_TOKEN, window);
      expect(square.salesReads - reads).toBe(0);
      expect(again.body.payouts).toEqual(first.body.payouts);
      expect(plain.body.payouts.some((payout) => "entries" in payout)).toBe(
        false,
      );

      writeEvidence("BANK_PAYOUTS_ARTIFACT_DIR", "bank-payout-entries", {
        clock: NOW,
        merchantId,
        payouts: first.body.payouts,
        entryCallsOnSecondRead: 0,
      });
    } finally {
      backend.close();
    }
  },
);

function sum(
  kind: string,
  type: string,
  count: number,
  grossMinor: number,
  feeMinor: number,
) {
  return {
    kind,
    type,
    count,
    grossMinor,
    feeMinor,
    netMinor: grossMinor - feeMinor,
  };
}

async function readPayouts(
  backend: Backend,
  token: string,
  query: string,
): Promise<Read> {
  const response = await backend.fetch(
    `${BASE_URL}/v1/admin/merchants/${merchantId}/reports/bank-payouts?${query}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  const body = (await response.json()) as Read["body"];
  return { status: response.status, body };
}

async function connect(backend: Backend): Promise<void> {
  const send = async (path: string, body: unknown): Promise<void> => {
    const response = await backend.fetch(
      `${BASE_URL}/v1/admin/merchants/${merchantId}/${path}`,
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${SERVICE_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (response.status !== 200)
      throw new Error(`${path} answered ${String(response.status)}`);
  };
  await send("square/connection", {
    environment: "production",
    grant: {
      kind: "authorization_code",
      code: "code-from-the-cafe",
      redirectUri: "https://pantry.example/callback",
    },
  });
  await send("payment-accounts/square", {
    paymentProviderBindingId: "payment_binding_square",
    locationId: LOCATION,
  });
}

type SquarePayout = {
  readonly id: string;
  readonly amount: number;
  status: string;
  readonly arrivalDay: number;
  readonly createdDay: number;
  readonly entries: readonly Readonly<{
    type: string;
    day: number;
    /** The gross and the fee in yen; 1,000 and 0 when not given. */
    gross?: number;
    fee?: number;
  }>[];
};

/** Square answers this many entries in a page, fewer than the limit asked. */
const ENTRY_PAGE = 2;

/** Square's payouts of one location, listed as Square lists them. */
class SquareBank {
  readonly #payouts: SquarePayout[];

  constructor(payouts: readonly SquarePayout[] = FIRST_PAYOUTS) {
    this.#payouts = payouts.map((payout) => ({ ...payout }));
  }

  payoutReads = 0;
  salesReads = 0;
  scope = true;
  down = false;
  salesDown = false;

  add(payout: SquarePayout): void {
    this.#payouts.unshift(payout);
  }

  status(id: string, status: string): void {
    const payout = this.#payouts.find((item) => item.id === id);
    if (payout === undefined) throw new Error(`No payout ${id}`);
    payout.status = status;
  }

  readonly fetch: typeof fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = url.pathname;
    if (path === "/oauth2/token")
      return Response.json({
        access_token: "sq-access",
        refresh_token: "sq-refresh",
        token_type: "bearer",
        expires_at: new Date(START + 30 * DAY).toISOString(),
        merchant_id: SELLER,
      });
    if (path === "/v2/merchants/me")
      return Response.json({
        merchant: {
          id: SELLER,
          business_name: "Pantry Café",
          country: "JP",
          currency: "JPY",
        },
      });
    if (path === `/v2/locations/${LOCATION}`)
      return Response.json({
        location: {
          id: LOCATION,
          name: "Café front",
          merchant_id: SELLER,
          country: "JP",
          currency: "JPY",
          status: "ACTIVE",
          capabilities: ["CREDIT_CARD_PROCESSING"],
        },
      });
    if (path === "/v2/payouts") return this.#list(url);
    const entries = /^\/v2\/payouts\/([^/]+)\/payout-entries$/u.exec(path);
    if (entries !== null) return this.#entries(url, entries[1] ?? "");
    return Response.json({ errors: [{ code: "NOT_FOUND" }] }, { status: 404 });
  };

  #refusal(): Response {
    return Response.json(
      {
        errors: [
          { category: "AUTHENTICATION_ERROR", code: "INSUFFICIENT_SCOPES" },
        ],
      },
      { status: 403 },
    );
  }

  #list(url: URL): Response {
    this.payoutReads += 1;
    if (this.down) return Response.json({}, { status: 503 });
    if (!this.scope) return this.#refusal();
    if (url.searchParams.get("location_id") !== LOCATION)
      return Response.json({ payouts: [] });
    const from = Date.parse(url.searchParams.get("begin_time") ?? "");
    const to = Date.parse(url.searchParams.get("end_time") ?? "");
    return Response.json({
      payouts: this.#payouts
        .filter((payout) => {
          const created = at(payout.createdDay);
          return from <= created && created < to;
        })
        .map((payout) => ({
          id: payout.id,
          status: payout.status,
          location_id: LOCATION,
          created_at: iso(payout.createdDay),
          amount_money: { amount: payout.amount, currency_code: "JPY" },
          arrival_date: date(payout.arrivalDay),
          type: "BATCH",
        })),
    });
  }

  #entries(url: URL, id: string): Response {
    this.salesReads += 1;
    if (this.salesDown) return Response.json({}, { status: 503 });
    if (!this.scope) return this.#refusal();
    const payout = this.#payouts.find((item) => item.id === id);
    if (payout === undefined)
      return Response.json({ errors: [] }, { status: 404 });
    const rows = [...payout.entries].sort(
      (left, right) => left.day - right.day,
    );
    if (url.searchParams.get("sort_order") === "DESC") rows.reverse();
    const first = Number(url.searchParams.get("cursor") ?? "0");
    const page = rows.slice(first, first + ENTRY_PAGE);
    const money = (amount: number) => ({ amount, currency_code: "JPY" });
    return Response.json({
      payout_entries: page.map((entry, index) => {
        const gross = entry.gross ?? 1_000;
        const fee = entry.fee ?? 0;
        return {
          id: `entry_${String(first + index)}`,
          payout_id: id,
          type: entry.type,
          effective_at: iso(entry.day),
          gross_amount_money: money(gross),
          fee_amount_money: money(fee),
          net_amount_money: money(gross - fee),
        };
      }),
      ...(first + ENTRY_PAGE < rows.length
        ? { cursor: String(first + ENTRY_PAGE) }
        : {}),
    });
  }
}

/** The payouts of the first journey. */
const FIRST_PAYOUTS: readonly SquarePayout[] = [
  {
    id: "sq_week",
    amount: 45_000,
    status: "PAID",
    arrivalDay: -8,
    createdDay: -9,
    entries: [
      { type: "FEE", day: -10.5 },
      { type: "CHARGE", day: -10 },
      { type: "CHARGE", day: -9.5 },
      { type: "REFUND", day: -9.2 },
    ],
  },
  {
    id: "sq_before_the_window",
    amount: 12_000,
    status: "PAID",
    arrivalDay: -19,
    createdDay: -21,
    entries: [
      { type: "CHARGE", day: -23 },
      { type: "CHARGE", day: -22 },
    ],
  },
  {
    id: "sq_taken_back",
    amount: -1_030,
    status: "PAID",
    arrivalDay: -7,
    createdDay: -8,
    entries: [{ type: "DEPOSIT_FEE", day: -8 }],
  },
  {
    id: "sq_after_the_window",
    amount: 20_000,
    status: "SENT",
    arrivalDay: 1,
    createdDay: -1,
    entries: [],
  },
  {
    id: "sq_long_ago",
    amount: 30_000,
    status: "PAID",
    arrivalDay: -40,
    createdDay: -41,
    entries: [],
  },
];
