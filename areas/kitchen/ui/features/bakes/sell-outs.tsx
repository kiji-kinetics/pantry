import React from "react";
import type {
  BakeBoard,
  SellOutBoard,
  SellOutBoardProduct,
} from "@kiji-kinetics/kitchen-control-api";
import {
  Button,
  CrmTable,
  useLatestRead,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
import { CloseDayDrawer } from "./close-day-drawer";
import { readSellOuts } from "./requests";

type SellOutText = BakesText["sellOuts"];

/** The days of the page's window; the agent reads up to 56. */
const DAYS = 7;

/**
 * Plan 106: the Last 7 days view of the Bakes page. One line gives what the
 * sell-outs of the last 7 days cost and what the waste cost; the table gives
 * each product. An operator or a higher role closes the day in a drawer.
 */
export function SellOutsView(
  props: Readonly<{
    organisationId: string;
    board: BakeBoard;
    mayCloseDay: boolean;
    reloadBoard: () => void;
    /** The Hours & roster page, for a shop that has no hours yet. */
    hoursHref: string | null;
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const text = useMessages(BAKES_MESSAGES).sellOuts;
  const common = useMessages(COMMON_MESSAGES);
  const [closing, setClosing] = React.useState(false);
  const read = React.useCallback(
    (signal: AbortSignal) => readSellOuts(organisationId, DAYS, signal),
    [organisationId],
  );
  const {
    read: loaded,
    reload,
    retry,
  } = useLatestRead(read, {
    pauseWhenHidden: true,
  });
  return (
    <section className="bakes-section" aria-labelledby="bakes-sell-outs">
      <div className="bakes-heading">
        <h2 id="bakes-sell-outs">{text.title}</h2>
        {props.mayCloseDay ? (
          <Button variant="primary" onClick={() => setClosing(true)}>
            {text.closeDay}
          </Button>
        ) : null}
      </div>
      {loaded.kind === "loading" ? (
        <PageSkeleton label={text.loading} />
      ) : loaded.kind === "failed" ? (
        <RecoverableError
          message={text.failed}
          action={
            <Button onClick={() => void retry()}>{common.tryAgain}</Button>
          }
        />
      ) : (
        <SellOutTable board={loaded.value} text={text} />
      )}
      <CloseDayDrawer
        organisationId={organisationId}
        board={props.board}
        open={closing}
        close={() => setClosing(false)}
        changed={async () => {
          props.reloadBoard();
          await reload();
        }}
        hoursHref={props.hoursHref}
      />
    </section>
  );
}

function SellOutTable(
  props: Readonly<{ board: SellOutBoard; text: SellOutText }>,
): React.ReactNode {
  const { board, text } = props;
  const money = board.currency;
  const { totals } = board;
  return (
    <>
      <p className="bakes-sell-out-totals">
        {money !== null &&
        totals.lostProfitMinor !== null &&
        totals.wasteMinor !== null
          ? text.totals(
              formatMoneyMinor(totals.lostProfitMinor, money),
              formatMoneyMinor(totals.wasteMinor, money),
            )
          : text.totalsPieces(totals.lostPieces, totals.wastePieces)}
      </p>
      {money === null ? (
        <p className="bakes-sell-out-note">{text.noMoney}</p>
      ) : null}
      <CrmTable
        label={text.table}
        rows={board.products}
        columns={columnsOf(text, board.timeZone, money)}
        rowId={(product) => product.variantId}
        rowLabel={(product) => product.title}
        emptyTitle={text.none}
        emptyDescription={text.noneDetail}
      />
    </>
  );
}

function columnsOf(
  text: SellOutText,
  timeZone: string,
  currency: string | null,
): readonly CrmColumn<SellOutBoardProduct>[] {
  const soldOut = (product: SellOutBoardProduct) =>
    sellOutText(product, text, timeZone);
  return [
    {
      id: "product",
      label: text.column.product,
      kind: "text",
      value: (product) => product.title,
      render: (product) => product.title,
    },
    {
      id: "soldOut",
      label: text.column.soldOut,
      kind: "text",
      value: soldOut,
      render: soldOut,
    },
    {
      id: "asks",
      label: text.column.asks,
      kind: "number",
      align: "end",
      value: (product) => product.asks,
      render: (product) => product.asks,
    },
    {
      id: "lost",
      label: text.column.lost,
      kind: "number",
      align: "end",
      value: (product) => product.money?.lostProfitMinor ?? product.lostPieces,
      render: (product) =>
        amountText(
          product.money?.lostProfitMinor ?? null,
          product.lostPieces,
          product,
          currency,
          text,
        ),
    },
    {
      id: "waste",
      label: text.column.waste,
      kind: "number",
      align: "end",
      value: (product) => product.money?.wasteMinor ?? product.wastePieces,
      render: (product) =>
        amountText(
          product.money?.wasteMinor ?? null,
          product.wastePieces,
          product,
          currency,
          text,
        ),
    },
  ];
}

/** "Sat 10:00–11:30, Sun 14:00, to close", in the shop's time zone. */
function sellOutText(
  product: SellOutBoardProduct,
  text: SellOutText,
  timeZone: string,
): string {
  const day = new Intl.DateTimeFormat(portalLocale(), {
    weekday: "short",
    timeZone: "UTC",
  });
  const time = new Intl.DateTimeFormat(portalLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
  return product.sellOuts
    .map((sellOut) => {
      const weekday = day.format(Date.parse(`${sellOut.localDate}T12:00:00Z`));
      if (sellOut.at === null) return `${weekday} ${text.asksOnly}`;
      const from = `${weekday} ${time.format(Date.parse(sellOut.at))}`;
      return sellOut.backAt === null
        ? text.allDay(from)
        : text.until(from, time.format(Date.parse(sellOut.backAt)));
    })
    .join(", ");
}

function amountText(
  minor: number | null,
  pieces: number,
  product: SellOutBoardProduct,
  currency: string | null,
  text: SellOutText,
): string {
  if (pieces === 0) return "—";
  if (minor === null || currency === null || product.money === null)
    return text.pieces(pieces);
  const amount = `${formatMoneyMinor(minor, currency)} · ${text.pieces(pieces)}`;
  return product.money.costSource === "shop_average"
    ? `${amount} (${text.averageCost})`
    : amount;
}
