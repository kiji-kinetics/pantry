import React from "react";
import {
  expectedCountMinor,
  type BakeBoard,
  type ShopDayView,
} from "@kiji-kinetics/kitchen-control-api";
import {
  Button,
  SideDrawer,
  typedCellText,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { PageLink } from "@kiji-kinetics/ui/page-link";

import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
import {
  closeShopDay,
  discardLeftovers,
  readBakes,
  readShopDay,
  refusalText,
  shopDayChanged,
} from "./requests";

type Text = BakesText["sellOuts"];
type OpenDay = Extract<ShopDayView, { state: "open" }>;

export function CloseDayDrawer(
  props: Readonly<{
    organisationId: string;
    board: BakeBoard | null;
    open: boolean;
    close: () => void;
    changed: () => Promise<void>;
    hoursHref: string | null;
  }>,
): React.ReactNode {
  const text = useMessages(BAKES_MESSAGES).sellOuts;
  return (
    <SideDrawer
      open={props.open}
      title={text.closeDayTitle}
      close={props.close}
    >
      <div className="side-drawer-body bakes-close-day">
        <section aria-labelledby="close-day-leftovers">
          <h3 id="close-day-leftovers" className="bakes-close-day-step">
            {text.leftoversStep}
          </h3>
          {props.board === null ? (
            <ReadLeftovers
              organisationId={props.organisationId}
              changed={props.changed}
              text={text}
            />
          ) : (
            <Leftovers
              organisationId={props.organisationId}
              board={props.board}
              changed={props.changed}
              text={text}
            />
          )}
        </section>
        <Day
          organisationId={props.organisationId}
          changed={props.changed}
          hoursHref={props.hoursHref}
          text={text}
        />
      </div>
    </SideDrawer>
  );
}

function ReadLeftovers(
  props: Readonly<{
    organisationId: string;
    changed: () => Promise<void>;
    text: Text;
  }>,
): React.ReactNode {
  const read = React.useCallback(
    (signal: AbortSignal) => readBakes(props.organisationId, signal),
    [props.organisationId],
  );
  const { read: loaded, reload } = useLatestRead(read);
  if (loaded.kind === "loading")
    return <p className="bakes-close-day-intro">{props.text.loading}</p>;
  if (loaded.kind === "failed")
    return (
      <p className="bakes-close-day-error" role="alert">
        {props.text.counterFailed}
      </p>
    );
  return (
    <Leftovers
      organisationId={props.organisationId}
      board={loaded.value}
      changed={async () => {
        await reload();
        await props.changed();
      }}
      text={props.text}
    />
  );
}

function Leftovers(
  props: Readonly<{
    organisationId: string;
    board: BakeBoard;
    changed: () => Promise<void>;
    text: Text;
  }>,
): React.ReactNode {
  const { text } = props;
  const language = useLanguage();
  const [kept, setKept] = React.useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = React.useState<string | null>(null);
  const discard = useMutation(
    (
      input: Readonly<{ inventoryItemId: string; pieces: number }>,
      idempotencyKey: string,
    ) =>
      discardLeftovers(
        props.organisationId,
        input.inventoryItemId,
        input.pieces,
        idempotencyKey,
      ),
    () => props.changed(),
  );
  const left = props.board.products.filter(
    (product) =>
      (product.counterPieces ?? 0) > 0 && !kept.has(product.inventoryItemId),
  );
  return (
    <>
      <p className="bakes-close-day-intro">{text.closeDayIntro}</p>
      {notice === null ? null : (
        <p className="bakes-close-day-notice" role="status">
          {notice}
        </p>
      )}
      {left.length === 0 ? (
        <p className="bakes-close-day-empty">{text.nothingLeft}</p>
      ) : (
        <ul className="bakes-close-day-list">
          {left.map((product) => {
            const pieces = product.counterPieces ?? 0;
            const state = discard.state(product.inventoryItemId);
            return (
              <li key={product.inventoryItemId} className="bakes-close-day-row">
                <span className="bakes-close-day-name">
                  {text.left(product.name, pieces)}
                </span>
                <span className="bakes-close-day-actions">
                  <Button
                    variant="danger"
                    disabled={state.kind === "running"}
                    onClick={() => {
                      void discard
                        .run(product.inventoryItemId, {
                          inventoryItemId: product.inventoryItemId,
                          pieces,
                        })
                        .then((outcome) => {
                          if (outcome.kind === "done")
                            setNotice(text.discarded(product.name, pieces));
                        });
                    }}
                  >
                    {text.discard(pieces)}
                  </Button>
                  <Button
                    onClick={() =>
                      setKept((current) =>
                        new Set(current).add(product.inventoryItemId),
                      )
                    }
                  >
                    {text.keep}
                  </Button>
                </span>
                {state.kind === "failed" ? (
                  <span className="bakes-close-day-error" role="alert">
                    {refusalText(language, state.error)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function Day(
  props: Readonly<{
    organisationId: string;
    changed: () => Promise<void>;
    hoursHref: string | null;
    text: Text;
  }>,
): React.ReactNode {
  const { text } = props;
  const read = React.useCallback(
    (signal: AbortSignal) => readShopDay(props.organisationId, signal),
    [props.organisationId],
  );
  const language = useLanguage();
  const { read: loaded, reload } = useLatestRead(read);
  if (loaded.kind === "loading")
    return <p className="bakes-close-day-intro">{text.loading}</p>;
  if (loaded.kind === "failed")
    return (
      <p className="bakes-close-day-error" role="alert">
        {refusalText(language, loaded.error, text.dayFailed)}
      </p>
    );
  const day = loaded.value;
  switch (day.state) {
    case "not_connected":
      return <p className="bakes-close-day-intro">{text.notConnected}</p>;
    case "shop_hours_not_set":
      return (
        <p className="bakes-close-day-intro">
          {text.hoursMissing}{" "}
          {props.hoursHref === null ? null : (
            <PageLink to={props.hoursHref}>{text.openHours}</PageLink>
          )}
        </p>
      );
    case "closed":
      return (
        <>
          <p className="bakes-close-day-notice" role="status">
            {text.closed(
              new Date(day.close.closedAt).toLocaleTimeString(portalLocale(), {
                hour: "2-digit",
                minute: "2-digit",
                timeZone: day.close.timeZone,
              }),
            )}{" "}
            {differenceText(
              text,
              day.close.difference.amountMinor,
              day.close.countedCash.currency,
            )}
          </p>
          <Summary summary={day.close.summary} text={text} />
        </>
      );
    case "open":
      return (
        <CashAndSummary
          organisationId={props.organisationId}
          day={day}
          reload={reload}
          changed={props.changed}
          text={text}
        />
      );
  }
}

const CLOSE = "close";

function CashAndSummary(
  props: Readonly<{
    organisationId: string;
    day: OpenDay;
    reload: () => Promise<void>;
    changed: () => Promise<void>;
    text: Text;
  }>,
): React.ReactNode {
  const { day, text } = props;
  const language = useLanguage();
  const currency = day.summary.currency;
  const [startFloat, setStartFloat] = React.useState("");
  const [counted, setCounted] = React.useState("");
  const [paidOut, setPaidOut] = React.useState("");
  const [nextFloat, setNextFloat] = React.useState(() =>
    majorText(day.summary.cash.openingFloat.amountMinor, currency),
  );
  const close = useMutation(
    (input: Parameters<typeof closeShopDay>[1], key: string) =>
      closeShopDay(props.organisationId, input, key),
    async () => {
      await props.reload();
      await props.changed();
    },
  );
  const state = close.state(CLOSE);
  const opening = day.firstClose ? (minorOf(startFloat, currency) ?? 0) : 0;
  const countedMinor = minorOf(counted, currency);
  const paidOutMinor = minorOf(paidOut, currency) ?? 0;
  const nextFloatMinor = minorOf(nextFloat, currency) ?? 0;
  const expected = expectedCountMinor({
    expectedBeforePaidOutMinor: day.expectedBeforePaidOutMinor,
    cashPaidOutMinor: paidOutMinor,
    ...(day.firstClose ? { openingFloatMinor: opening } : {}),
  });
  const money = (minor: number) => formatMoneyMinor(minor, currency);
  const toSafe = countedMinor === null ? null : countedMinor - nextFloatMinor;
  return (
    <>
      <section aria-labelledby="close-day-cash">
        <h3 id="close-day-cash" className="bakes-close-day-step">
          {text.cashStep}
        </h3>
        <div className="bakes-cash-fields">
          {day.firstClose ? (
            <CashField
              label={text.startFloat}
              hint={text.startFloatHint}
              value={startFloat}
              change={setStartFloat}
            />
          ) : null}
          <CashField label={text.counted} value={counted} change={setCounted} />
          <CashField
            label={text.paidOut}
            hint={text.paidOutHint}
            value={paidOut}
            change={setPaidOut}
          />
          <CashField
            label={text.nextFloat}
            value={nextFloat}
            change={setNextFloat}
          />
        </div>
        <p className="bakes-cash-result" role="status">
          {text.expected(money(expected))}
          {countedMinor === null
            ? null
            : ` ${differenceText(text, countedMinor - expected, currency)}`}
          {toSafe === null || toSafe === 0
            ? null
            : ` ${toSafe > 0 ? text.toSafe(money(toSafe)) : text.fromSafe(money(-toSafe))}`}
        </p>
      </section>
      <Summary summary={day.summary} text={text} />
      {state.kind === "failed" ? (
        <p className="bakes-close-day-error" role="alert">
          {shopDayChanged(state.error)
            ? text.changed
            : refusalText(language, state.error)}
        </p>
      ) : null}
      <Button
        variant="primary"
        disabled={countedMinor === null || state.kind === "running"}
        onClick={() => {
          if (countedMinor === null) return;
          void close
            .run(CLOSE, {
              countedCashMinor: countedMinor,
              cashPaidOutMinor: paidOutMinor,
              nextFloatMinor,
              ...(day.firstClose ? { openingFloatMinor: opening } : {}),
              expectedBeforePaidOutMinor: day.expectedBeforePaidOutMinor,
              businessDate: day.summary.businessDate,
            })
            .then((outcome) => {
              if (outcome.kind === "failed" && shopDayChanged(outcome.error))
                void props.reload();
            });
        }}
      >
        {state.kind === "running" ? text.closing : text.closeTheDay}
      </Button>
    </>
  );
}

function CashField(
  props: Readonly<{
    label: string;
    hint?: string;
    value: string;
    change: (value: string) => void;
  }>,
): React.ReactNode {
  const id = React.useId();
  return (
    <div className="bakes-cash-field">
      <label className="bakes-cash-label" htmlFor={id}>
        {props.label}
      </label>
      <input
        id={id}
        className="bakes-cash-input"
        value={props.value}
        inputMode="decimal"
        aria-describedby={props.hint === undefined ? undefined : `${id}-hint`}
        onChange={(event) => props.change(event.target.value)}
      />
      {props.hint === undefined ? null : (
        <span id={`${id}-hint`} className="bakes-cash-hint">
          {props.hint}
        </span>
      )}
    </div>
  );
}

function Summary(
  props: Readonly<{ summary: OpenDay["summary"]; text: Text }>,
): React.ReactNode {
  const { summary, text } = props;
  const money = (minor: number) => formatMoneyMinor(minor, summary.currency);
  const refunded = summary.refunds.reduce(
    (sum, refund) => sum + refund.amount.amountMinor,
    0,
  );
  const tenders = new Map<
    OpenDay["summary"]["tenders"][number]["tender"],
    number
  >();
  for (const tender of summary.tenders)
    tenders.set(
      tender.tender,
      (tenders.get(tender.tender) ?? 0) + tender.amount.amountMinor,
    );
  return (
    <section aria-labelledby="close-day-summary">
      <h3 id="close-day-summary" className="bakes-close-day-step">
        {text.summaryStep}
      </h3>
      {summary.sales.length === 0 ? (
        <p className="bakes-close-day-empty">{text.noSales}</p>
      ) : (
        <table className="bakes-day-table">
          <thead>
            <tr>
              <th scope="col">{text.sales}</th>
              <th scope="col" className="bakes-day-number">
                {text.amount}
              </th>
              <th scope="col" className="bakes-day-number">
                {text.tax}
              </th>
            </tr>
          </thead>
          <tbody>
            {summary.sales.map((sale) => (
              <tr
                key={`${sale.channel}:${sale.ratePercent}:${sale.export ? "export" : "domestic"}`}
              >
                <th scope="row">
                  {sale.export
                    ? text.exportRow(text.channels[sale.channel])
                    : text.saleRow(
                        text.channels[sale.channel],
                        sale.ratePercent,
                      )}
                </th>
                <td className="bakes-day-number">
                  {money(sale.amount.amountMinor)}
                </td>
                <td className="bakes-day-number">
                  {money(sale.tax.amountMinor)}
                </td>
              </tr>
            ))}
            {refunded === 0 ? null : (
              <tr>
                <th scope="row">{text.refunds}</th>
                <td className="bakes-day-number">{money(-refunded)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      )}
      {tenders.size === 0 ? null : (
        <table className="bakes-day-table">
          <thead>
            <tr>
              <th scope="col">{text.paidWith}</th>
              <th scope="col" className="bakes-day-number" />
            </tr>
          </thead>
          <tbody>
            {[...tenders].map(([tender, amount]) => (
              <tr key={tender}>
                <th scope="row">{text.tenders[tender]}</th>
                <td className="bakes-day-number">{money(amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {summary.exceptions.length === 0 ? null : (
        <p className="bakes-close-day-notice">
          {text.exceptions(
            new Set(summary.exceptions.map((each) => each.orderId)).size,
          )}
        </p>
      )}
    </section>
  );
}

function differenceText(text: Text, minor: number, currency: string): string {
  if (minor === 0) return text.matches;
  const amount = formatMoneyMinor(Math.abs(minor), currency);
  return minor < 0 ? text.short(amount) : text.over(amount);
}

function fractionDigits(currency: string): number {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

function minorOf(typed: string, currency: string): number | null {
  const text = typedCellText(typed).replace(/[,\s¥円$]/gu, "");
  const digits = fractionDigits(currency);
  const match = /^([0-9]{1,12})(?:\.([0-9]*))?$/u.exec(text);
  if (match === null) return null;
  const fraction = (match[2] ?? "").padEnd(digits, "0");
  if (fraction.length > digits) return null;
  return Number(match[1]) * 10 ** digits + Number(fraction || "0");
}

function majorText(minor: number, currency: string): string {
  const digits = fractionDigits(currency);
  return digits === 0 ? String(minor) : (minor / 10 ** digits).toFixed(digits);
}
