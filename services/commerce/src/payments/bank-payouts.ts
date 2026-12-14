// The money that Square sends to the merchant's bank (spec section 12). The providers decide when a payout moves, so each read asks them and
// keeps what they answer: a provider that does not answer leaves the last record
// in the view. Square fixes the entries of a payout when it makes the payout,
// so each entry is read once: the sales window and a sum for each entry type.
import type {
  CommerceBankPayoutEntryKind,
  CommerceBankPayoutEntrySumV1,
  CommerceBankPayoutsV1,
  CommerceBankPayoutSourceV1,
  CommerceBankPayoutV1,
} from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";

import type { CommerceDatabase } from "../database.ts";
import type { SquareConnectionV1 } from "./square/square-connection.ts";
import type { SquarePaymentAccounts } from "./square/square-payments.ts";

type BankPayoutWindow = Readonly<{ start: string; end: string }>;

type Provider = CommerceBankPayoutV1["provider"];
type Status = CommerceBankPayoutV1["status"];
type SourceState = CommerceBankPayoutSourceV1["state"];

/** One Square location. */
type Source = Readonly<{ provider: Provider; account: string }>;

type Listed = Readonly<{
  payoutId: string;
  amountMinor: number;
  currency: string;
  status: Status;
  arrivalDate: string;
  sentAt: string;
  /** False when the provider cannot list the sales of this payout. */
  listsSales: boolean;
}>;

type ListAnswer = Readonly<{
  state: SourceState;
  payouts: readonly Listed[];
  /** True when the provider had more payouts than this read looked at. */
  more: boolean;
}>;

type Sales = Readonly<{ from: string; to: string }>;

/** Each entry of one payout: its sales window and a sum for each type. */
type Entries = Readonly<{
  sales: Sales | null;
  sums: readonly CommerceBankPayoutEntrySumV1[];
}>;

type Row = Readonly<{
  provider: Provider;
  account: string;
  payoutId: string;
  amountMinor: number;
  currency: string;
  status: Status;
  arrivalDate: string;
  sentAt: string;
  salesFrom: string | null;
  salesTo: string | null;
  /** 1 when every entry of the payout is read. */
  salesRead: 0 | 1;
}>;

const PAGE_SIZE = 100;
/** The pages of payouts that one read looks at, for each source. */
const LIST_PAGES = 5;
/** The payouts that one read returns. */
const PAYOUT_LIMIT = 200;
/** The payouts whose entries one read looks up; the next read goes on. */
const SALES_READS = 32;
const SALES_READS_AT_ONCE = 6;
/**
 * The pages of entries of one payout (100 each). A payout with more stays
 * unread, and the next read tries it again.
 */
const ENTRY_PAGES = 50;
/** The longest window that one read takes. */
const MAX_WINDOW_DAYS = 370;
/** Square lists by creation time; a payout arrives within these days of it. */
const SQUARE_ARRIVAL_DAYS = 14;
const DAY_MS = 86_400_000;

/**
 * Square's entry types that a reader of the books knows (the ActivityType
 * enum of the Payouts API, version 2026-11-18). Each other type is `other`.
 */
const SQUARE_ENTRY_KINDS: Readonly<
  Record<string, Exclude<CommerceBankPayoutEntryKind, "other">>
> = {
  CHARGE: "charge",
  REFUND: "refund",
  FEE: "fee",
  PROCESSING_FEE: "fee",
  PROCESSING_FEE_REFUND: "fee",
  UNDO_PROCESSING_FEE_REFUND: "fee",
  OPEN_DISPUTE: "dispute",
  DISPUTE: "dispute",
  HOLD_ADJUSTMENT: "hold",
  RELEASE_ADJUSTMENT: "hold",
};

/** Square's entries that are sales, not refunds or fees. */
const SQUARE_SALE_TYPE = "CHARGE";

/** A half-open window of calendar days; null when it is not one. */
export function parseBankPayoutWindow(
  start: string | null,
  end: string | null,
): BankPayoutWindow | null {
  if (start === null || end === null) return null;
  const from = dayStart(start);
  const to = dayStart(end);
  if (from === null || to === null) return null;
  if (from >= to || to - from > MAX_WINDOW_DAYS * DAY_MS) return null;
  return { start, end };
}

function dayStart(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) return null;
  const at = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isNaN(at) || isoDay(at) !== day ? null : at;
}

function isoDay(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

export class BankPayouts {
  readonly #database: CommerceDatabase;
  readonly #square: SquarePaymentAccounts | undefined;
  readonly #now: () => string;

  constructor(
    options: Readonly<{
      database: CommerceDatabase;
      square?: SquarePaymentAccounts;
      now: () => string;
    }>,
  ) {
    this.#database = options.database;
    this.#square = options.square;
    this.#now = options.now;
  }

  /**
   * The payouts of a window. With `entries`, each payout whose entries are
   * read carries their sums.
   */
  async read(
    merchantId: string,
    window: BankPayoutWindow,
    options: Readonly<{ entries: boolean }> = { entries: false },
  ): Promise<CommerceBankPayoutsV1> {
    const sources = this.#sources(merchantId);
    const answers = await Promise.all(
      sources.map((source) =>
        this.#listSquare(merchantId, source.account, window),
      ),
    );
    this.#database.transaction(() => {
      sources.forEach((source, index) => {
        for (const payout of answers[index]?.payouts ?? [])
          this.#keep(merchantId, source, payout);
      });
    });
    await this.#readEntries(merchantId, sources, window);
    const rows = this.#rows(merchantId, window);
    const sums = options.entries
      ? this.#sums(merchantId, window)
      : new Map<string, CommerceBankPayoutEntrySumV1[]>();
    const merchant = this.#database
      .prepare("SELECT revision FROM merchant WHERE merchant_id = ?")
      .get<{ revision: number }>(merchantId);
    return {
      schemaVersion: "commerce.bank-payouts.v1",
      merchantId,
      ...(merchant === undefined
        ? {}
        : { merchantRevision: merchant.revision }),
      sources: sourceStates(sources, answers),
      truncated:
        rows.length > PAYOUT_LIMIT || answers.some((answer) => answer.more),
      payouts: rows
        .slice(0, PAYOUT_LIMIT)
        .map((row) =>
          toPayout(
            row,
            options.entries && row.salesRead === 1
              ? (sums.get(payoutKey(row)) ?? [])
              : undefined,
          ),
        ),
    };
  }

  #sources(merchantId: string): readonly Source[] {
    const square = (this.#square?.list(merchantId) ?? []).map(
      (account) => account.locationId,
    );
    return [...new Set(square)].map((account): Source => ({
      provider: "square",
      account,
    }));
  }

  async #listSquare(
    merchantId: string,
    location: string,
    window: BankPayoutWindow,
  ): Promise<ListAnswer> {
    const connections = this.#square?.connections;
    if (connections === undefined) return failedList("unavailable");
    const begin = Date.parse(`${window.start}T00:00:00.000Z`);
    // A shop ahead of UTC sends a payout on the day before its date in UTC.
    const end = Math.min(
      Date.parse(`${window.end}T00:00:00.000Z`) + DAY_MS,
      Date.parse(this.#now()),
    );
    const beginTime = begin - SQUARE_ARRIVAL_DAYS * DAY_MS;
    if (beginTime >= end) return { state: "read", payouts: [], more: false };
    const payouts: Listed[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < LIST_PAGES; page += 1) {
      const query = new URLSearchParams({
        location_id: location,
        begin_time: new Date(beginTime).toISOString(),
        end_time: new Date(end).toISOString(),
        sort_order: "DESC",
        limit: String(PAGE_SIZE),
      });
      if (cursor !== undefined) query.set("cursor", cursor);
      const answer = await connections.readProvider(
        merchantId,
        `/v2/payouts?${query}`,
      );
      if (answer.kind !== "ok")
        return failedList(squareFailure(connections.read(merchantId), answer));
      const data = Array.isArray(answer.body.payouts)
        ? answer.body.payouts
        : [];
      payouts.push(
        ...data
          .flatMap(parseSquarePayout)
          .filter(
            (payout) =>
              window.start <= payout.arrivalDate &&
              payout.arrivalDate < window.end,
          ),
      );
      const next = answer.body.cursor;
      if (typeof next !== "string" || next === "")
        return { state: "read", payouts, more: false };
      cursor = next;
    }
    return { state: "read", payouts, more: true };
  }

  /**
   * Keeps what the provider answered. A payout that the provider did not
   * change writes no row: each read lists the payouts of its window again.
   */
  #keep(merchantId: string, source: Source, payout: Listed): void {
    this.#database
      .prepare(
        `INSERT INTO bank_payout (
           merchant_id, provider, provider_payout_id, provider_account,
           amount_minor, currency, status, arrival_date, sent_at, sales_read, read_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (merchant_id, provider, provider_payout_id) DO UPDATE SET
           amount_minor = excluded.amount_minor,
           currency = excluded.currency,
           status = excluded.status,
           arrival_date = excluded.arrival_date,
           read_at = excluded.read_at
         WHERE bank_payout.amount_minor IS NOT excluded.amount_minor
            OR bank_payout.currency IS NOT excluded.currency
            OR bank_payout.status IS NOT excluded.status
            OR bank_payout.arrival_date IS NOT excluded.arrival_date`,
      )
      .run(
        merchantId,
        source.provider,
        payout.payoutId,
        source.account,
        payout.amountMinor,
        payout.currency,
        payout.status,
        payout.arrivalDate,
        payout.sentAt,
        payout.listsSales ? 0 : 1,
        this.#now(),
      );
  }

  /**
   * Reads every entry of the kept payouts that are not read yet, newest
   * first, and keeps the sales window and the sums in one write.
   */
  async #readEntries(
    merchantId: string,
    sources: readonly Source[],
    window: BankPayoutWindow,
  ): Promise<void> {
    const connected = new Set(
      sources.map((source) => `${source.provider}:${source.account}`),
    );
    const waiting = this.#database
      .prepare(
        `SELECT provider, provider_account AS account, provider_payout_id AS payoutId
         FROM bank_payout
         WHERE merchant_id = ? AND sales_read = 0
           AND arrival_date >= ? AND arrival_date < ?
         ORDER BY arrival_date DESC, provider_payout_id`,
      )
      .all<Pick<Row, "provider" | "account" | "payoutId">>(
        merchantId,
        window.start,
        window.end,
      )
      .filter((row) => connected.has(`${row.provider}:${row.account}`))
      .slice(0, SALES_READS);
    for (let index = 0; index < waiting.length; index += SALES_READS_AT_ONCE) {
      await Promise.all(
        waiting.slice(index, index + SALES_READS_AT_ONCE).map(async (row) => {
          const entries = await this.#squareEntries(merchantId, row.payoutId);
          if (entries !== undefined)
            this.#keepEntries(merchantId, row, entries);
        }),
      );
    }
  }

  /** The one writer of a payout's entries: its sums and its sales window. */
  #keepEntries(
    merchantId: string,
    row: Pick<Row, "provider" | "payoutId">,
    entries: Entries,
  ): void {
    this.#database.transaction(() => {
      const insert = this.#database.prepare(
        `INSERT INTO bank_payout_entry_type (
           merchant_id, provider, provider_payout_id, entry_type,
           entry_count, gross_minor, fee_minor, net_minor
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (merchant_id, provider, provider_payout_id, entry_type)
         DO NOTHING`,
      );
      for (const sum of entries.sums)
        insert.run(
          merchantId,
          row.provider,
          row.payoutId,
          sum.type,
          sum.count,
          sum.grossMinor,
          sum.feeMinor,
          sum.netMinor,
        );
      this.#database
        .prepare(
          `UPDATE bank_payout SET sales_read = 1, sales_from = ?, sales_to = ?
           WHERE merchant_id = ? AND provider = ? AND provider_payout_id = ?`,
        )
        .run(
          entries.sales?.from ?? null,
          entries.sales?.to ?? null,
          merchantId,
          row.provider,
          row.payoutId,
        );
    });
  }

  /**
   * Every entry of one Square payout, page by page: the first and the last
   * sale, and a sum for each entry type. Undefined when a page fails or the
   * payout has more pages than one read takes.
   */
  async #squareEntries(
    merchantId: string,
    payoutId: string,
  ): Promise<Entries | undefined> {
    const connections = this.#square?.connections;
    if (connections === undefined) return undefined;
    const sums = new Map<string, EntrySum>();
    let from: number | null = null;
    let to: number | null = null;
    let cursor: string | undefined;
    for (let page = 0; page < ENTRY_PAGES; page += 1) {
      const query = new URLSearchParams({
        sort_order: "ASC",
        limit: String(PAGE_SIZE),
      });
      if (cursor !== undefined) query.set("cursor", cursor);
      const answer = await connections.readProvider(
        merchantId,
        `/v2/payouts/${encodeURIComponent(payoutId)}/payout-entries?${query}`,
      );
      if (answer.kind !== "ok") return undefined;
      const entries: readonly unknown[] = Array.isArray(
        answer.body.payout_entries,
      )
        ? answer.body.payout_entries
        : [];
      for (const raw of entries) {
        const entry = parseSquareEntry(raw);
        if (entry === null) return undefined;
        const sum = sums.get(entry.type) ?? {
          kind: SQUARE_ENTRY_KINDS[entry.type] ?? "other",
          type: entry.type,
          count: 0,
          grossMinor: 0,
          feeMinor: 0,
          netMinor: 0,
        };
        sums.set(entry.type, {
          ...sum,
          count: sum.count + 1,
          grossMinor: sum.grossMinor + entry.grossMinor,
          feeMinor: sum.feeMinor + entry.feeMinor,
          netMinor: sum.netMinor + entry.netMinor,
        });
        if (entry.type === SQUARE_SALE_TYPE && entry.effectiveAt !== null) {
          if (from === null || entry.effectiveAt < from)
            from = entry.effectiveAt;
          if (to === null || entry.effectiveAt > to) to = entry.effectiveAt;
        }
      }
      const next = answer.body.cursor;
      if (typeof next !== "string" || next === "")
        return {
          sales:
            from === null || to === null
              ? null
              : {
                  from: new Date(from).toISOString(),
                  to: new Date(to).toISOString(),
                },
          sums: [...sums.values()].sort((left, right) =>
            left.type < right.type ? -1 : left.type > right.type ? 1 : 0,
          ),
        };
      cursor = next;
    }
    return undefined;
  }

  /** The sums of the read payouts of a window, by payout. */
  #sums(
    merchantId: string,
    window: BankPayoutWindow,
  ): ReadonlyMap<string, CommerceBankPayoutEntrySumV1[]> {
    const rows = this.#database
      .prepare(
        `SELECT entry.provider AS provider,
           entry.provider_payout_id AS payoutId, entry.entry_type AS type,
           entry.entry_count AS count, entry.gross_minor AS grossMinor,
           entry.fee_minor AS feeMinor, entry.net_minor AS netMinor
         FROM bank_payout_entry_type AS entry
         JOIN bank_payout AS payout
           ON payout.merchant_id = entry.merchant_id
          AND payout.provider = entry.provider
          AND payout.provider_payout_id = entry.provider_payout_id
         WHERE payout.merchant_id = ?
           AND payout.arrival_date >= ? AND payout.arrival_date < ?
         ORDER BY entry.provider_payout_id, entry.entry_type`,
      )
      .all<
        Pick<Row, "provider" | "payoutId"> &
          Omit<CommerceBankPayoutEntrySumV1, "kind">
      >(merchantId, window.start, window.end);
    const sums = new Map<string, CommerceBankPayoutEntrySumV1[]>();
    for (const { provider, payoutId, ...sum } of rows) {
      const key = payoutKey({ provider, payoutId });
      sums.set(key, [
        ...(sums.get(key) ?? []),
        { kind: SQUARE_ENTRY_KINDS[sum.type] ?? "other", ...sum },
      ]);
    }
    return sums;
  }

  #rows(merchantId: string, window: BankPayoutWindow): readonly Row[] {
    return this.#database
      .prepare(
        `SELECT provider, provider_account AS account,
           provider_payout_id AS payoutId, amount_minor AS amountMinor, currency,
           status, arrival_date AS arrivalDate, sent_at AS sentAt,
           sales_from AS salesFrom, sales_to AS salesTo,
           sales_read AS salesRead
         FROM bank_payout
         WHERE merchant_id = ? AND arrival_date >= ? AND arrival_date < ?
         ORDER BY arrival_date DESC, provider_payout_id
         LIMIT ?`,
      )
      .all<Row>(merchantId, window.start, window.end, PAYOUT_LIMIT + 1);
  }
}

function failedList(state: Exclude<SourceState, "read">): ListAnswer {
  return { state, payouts: [], more: false };
}

/**
 * Square's connection names why it stopped: a scope that the seller did not
 * grant, a token that Square refused to refresh, or the application removed
 * in Square. Another refusal is read by its status.
 */
function squareFailure(
  connection: SquareConnectionV1 | undefined,
  answer:
    | Readonly<{ kind: "unavailable" }>
    | Readonly<{ kind: "refused"; status: number }>,
): Exclude<SourceState, "read"> {
  switch (connection?.state) {
    case "scope_missing":
    case "refresh_failed":
    case "revoked":
      return connection.state;
    case "connected":
    case undefined:
      return failure(answer);
  }
}

/** A provider that refuses the key or the token needs a new permission. */
function failure(
  answer:
    | Readonly<{ kind: "unavailable" }>
    | Readonly<{ kind: "refused"; status: number }>,
): Exclude<SourceState, "read"> {
  return answer.kind === "refused" &&
    (answer.status === 401 || answer.status === 403)
    ? "needs_permission"
    : "unavailable";
}

/** One state for each provider: the worst of its sources. */
function sourceStates(
  sources: readonly Source[],
  answers: readonly ListAnswer[],
): CommerceBankPayoutsV1["sources"] {
  const states = new Map<Provider, SourceState>();
  sources.forEach((source, index) => {
    const state = answers[index]?.state ?? "unavailable";
    const known = states.get(source.provider);
    // A cause that the operator must act on stays over an outage.
    if (
      known === undefined ||
      ((known === "read" || known === "unavailable") && state !== "read")
    )
      states.set(source.provider, state);
  });
  return [...states].map(([provider, state]) => ({ provider, state }));
}

type EntrySum = CommerceBankPayoutEntrySumV1;

function payoutKey(row: Pick<Row, "provider" | "payoutId">): string {
  return `${row.provider}:${row.payoutId}`;
}

function toPayout(
  row: Row,
  entries: readonly CommerceBankPayoutEntrySumV1[] | undefined,
): CommerceBankPayoutV1 {
  return {
    provider: row.provider,
    payoutId: row.payoutId,
    amount: { amountMinor: row.amountMinor, currency: row.currency },
    status: row.status,
    arrivalDate: row.arrivalDate,
    sentAt: row.sentAt,
    sales:
      row.salesFrom === null || row.salesTo === null
        ? null
        : { from: row.salesFrom, to: row.salesTo },
    ...(entries === undefined ? {} : { entries }),
  };
}

type SquareEntry = Readonly<{
  type: string;
  /** Epoch milliseconds; null when Square gives no time. */
  effectiveAt: number | null;
  grossMinor: number;
  feeMinor: number;
  netMinor: number;
}>;

/**
 * One entry of the Payouts API: its type and its gross, fee and net money.
 * A missing fee is 0, and a missing net is the gross less the fee. Null for
 * an entry with no type or with an amount that is not an integer.
 */
function parseSquareEntry(raw: unknown): SquareEntry | null {
  if (!isRecord(raw) || typeof raw.type !== "string" || raw.type === "")
    return null;
  const amount = (money: unknown): number | null | undefined => {
    if (money === undefined || money === null) return undefined;
    return isRecord(money) && Number.isSafeInteger(money.amount)
      ? (money.amount as number)
      : null;
  };
  const gross = amount(raw.gross_amount_money);
  const fee = amount(raw.fee_amount_money) ?? 0;
  const net = amount(raw.net_amount_money);
  if (gross === null || fee === null || net === null) return null;
  if (gross === undefined && net === undefined) return null;
  const grossMinor = gross ?? (net as number) + fee;
  return {
    type: raw.type,
    effectiveAt: isInstant(raw.effective_at)
      ? Date.parse(raw.effective_at)
      : null,
    grossMinor,
    feeMinor: fee,
    netMinor: net ?? grossMinor - fee,
  };
}

function parseSquarePayout(raw: unknown): readonly Listed[] {
  if (
    !isRecord(raw) ||
    typeof raw.id !== "string" ||
    !isRecord(raw.amount_money) ||
    !Number.isSafeInteger(raw.amount_money.amount) ||
    !isInstant(raw.created_at)
  )
    return [];
  // The sandbox on 2026-11-03 answers `currency_code`; the reference says `currency`.
  const currency = raw.amount_money.currency_code ?? raw.amount_money.currency;
  if (typeof currency !== "string") return [];
  const status = squareStatus(raw.status);
  if (status === null) return [];
  const sentAt = new Date(raw.created_at).toISOString();
  return [
    {
      payoutId: raw.id,
      amountMinor: raw.amount_money.amount as number,
      currency,
      status,
      arrivalDate:
        typeof raw.arrival_date === "string" &&
        dayStart(raw.arrival_date) !== null
          ? raw.arrival_date
          : sentAt.slice(0, 10),
      sentAt,
      listsSales: true,
    },
  ];
}

function squareStatus(raw: unknown): Status | null {
  switch (raw) {
    case "SENT":
      return "on_its_way";
    case "PAID":
      return "arrived";
    case "FAILED":
      return "failed";
    default:
      return null;
  }
}

function isInstant(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
