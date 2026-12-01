// A Square that only records calls and answers them: OAuth, the token's status,
// the seller, one location, payouts and card payments.
import { isRecord } from "@kiji-kinetics/std";

export const SQUARE_OAUTH = {
  clientId: "sq0idp-cafe-app",
  clientSecret: "sq0csp-secret",
};
const SELLER = "MLCAFESELLER";
export const SQUARE_LOCATION = "LCAFEFRONT";
const DAY = 86_400_000;
export const SQUARE_SCOPES = [
  "DEVICE_CREDENTIAL_MANAGEMENT",
  "DEVICES_READ",
  "MERCHANT_PROFILE_READ",
  "PAYMENTS_READ",
  "PAYMENTS_WRITE",
  "PAYOUTS_READ",
];
/** Square refuses the card of this source token. */
const DECLINED_TOKEN = "cnon:card-nonce-declined";

type SquarePayment = { id: string; status: string } & Record<string, unknown>;

/** Square's OAuth, token status, seller, location and payouts list. */
export class FakeSquare {
  readonly #clock: () => number;
  #issued = 0;
  scopes: readonly string[] = SQUARE_SCOPES;
  payouts: "ok" | "no_scope" | "revoked" = "ok";
  refuseRefresh = false;
  payoutCalls = 0;
  /** The state of the next payments. */
  paymentStatus: "COMPLETED" | "PENDING" = "COMPLETED";
  /** When set, the next payment is made but its answer is lost. */
  loseNextPaymentAnswer = false;
  /** Square answers payments with this status, and makes none. */
  paymentsFail: 402 | 409 | 503 | null = null;
  /** What happens elsewhere while Square makes the next payment. */
  duringNextPayment: (() => Promise<void>) | null = null;
  /** The café's access token does not work for payments. */
  paymentsRevoked = false;
  /** Each payment that Square made, under its idempotency key. */
  readonly payments = new Map<string, SquarePayment>();

  constructor(clock: () => number) {
    this.#clock = clock;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = url.pathname;
    if (path === "/oauth2/token") return this.#token(init);
    if (path === "/oauth2/token/status")
      return Response.json({
        scopes: this.scopes,
        client_id: SQUARE_OAUTH.clientId,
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
    if (path === `/v2/locations/${SQUARE_LOCATION}` || path === "/v2/locations")
      return this.#location(path);
    if (path === "/v2/payouts") return this.#payouts();
    if (path.startsWith("/v2/payments") && this.paymentsRevoked)
      return this.#revoked();
    if (path === "/v2/payments") {
      const during = this.duringNextPayment;
      this.duringNextPayment = null;
      await during?.();
      return this.#pay(init);
    }
    const paid = [...this.payments.values()].find(
      ({ id }) => path === `/v2/payments/${id}`,
    );
    if (paid !== undefined) return Response.json({ payment: paid });
    return Response.json({ errors: [{ code: "NOT_FOUND" }] }, { status: 404 });
  };

  #token(init: RequestInit | undefined): Response {
    const body: unknown = JSON.parse(String(init?.body ?? "{}"));
    if (
      isRecord(body) &&
      body.grant_type === "refresh_token" &&
      this.refuseRefresh
    )
      return Response.json(
        {
          errors: [{ category: "AUTHENTICATION_ERROR", code: "UNAUTHORIZED" }],
        },
        { status: 401 },
      );
    this.#issued += 1;
    return Response.json({
      access_token: `sq-access-${String(this.#issued)}`,
      refresh_token: `sq-refresh-${String(this.#issued)}`,
      token_type: "bearer",
      expires_at: new Date(this.#clock() + 30 * DAY).toISOString(),
      merchant_id: SELLER,
    });
  }

  #location(path: string): Response {
    const location = {
      id: SQUARE_LOCATION,
      name: "Café front",
      merchant_id: SELLER,
      country: "JP",
      currency: "JPY",
      status: "ACTIVE",
      capabilities: ["CREDIT_CARD_PROCESSING"],
    };
    if (this.payouts === "revoked") return this.#revoked();
    return Response.json(
      path === "/v2/locations" ? { locations: [location] } : { location },
    );
  }

  #pay(init: RequestInit | undefined): Response {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (this.paymentsFail === 409 || this.paymentsFail === 503)
      return Response.json(
        { errors: [{ category: "API_ERROR", code: "CONFLICT" }] },
        { status: this.paymentsFail },
      );
    if (body.source_id === DECLINED_TOKEN || this.paymentsFail === 402)
      return Response.json(
        {
          errors: [{ category: "PAYMENT_METHOD_ERROR", code: "CARD_DECLINED" }],
        },
        { status: 402 },
      );
    const key = String(body.idempotency_key);
    const payment = this.payments.get(key) ?? {
      id: `SQUARE_PAYMENT_${this.payments.size + 1}`,
      status: this.paymentStatus,
      reference_id: body.reference_id,
      amount_money: body.amount_money,
    };
    this.payments.set(key, payment);
    if (this.loseNextPaymentAnswer) {
      this.loseNextPaymentAnswer = false;
      return Response.json({ errors: [] }, { status: 502 });
    }
    return Response.json({ payment });
  }

  #payouts(): Response {
    this.payoutCalls += 1;
    if (this.payouts === "revoked") return this.#revoked();
    if (this.payouts === "no_scope")
      return Response.json(
        {
          errors: [
            { category: "AUTHENTICATION_ERROR", code: "INSUFFICIENT_SCOPES" },
          ],
        },
        { status: 403 },
      );
    return Response.json({ payouts: [] });
  }

  #revoked(): Response {
    return Response.json(
      {
        errors: [
          { category: "AUTHENTICATION_ERROR", code: "ACCESS_TOKEN_REVOKED" },
        ],
      },
      { status: 401 },
    );
  }
}
