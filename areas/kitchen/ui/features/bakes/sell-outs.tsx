import React from "react";
import type {
  BakeBoard,
  SellOutBoard,
  SellOutBoardProduct,
} from "@kiji-kinetics/kitchen-control-api";
import {
  Button,
  CrmTable,
  SideDrawer,
  useLatestRead,
  useMutation,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";

import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
import { discardLeftovers, readSellOuts, refusalText } from "./requests";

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
        discarded={async () => {
          props.reloadBoard();
          await reload();
        }}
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

/**
 * Plan 106: Close the day. Each product with pieces left on the counter has
 * one row: Discard records them as waste; Keep leaves them for tomorrow.
 */
function CloseDayDrawer(
  props: Readonly<{
    organisationId: string;
    board: BakeBoard;
    open: boolean;
    close: () => void;
    discarded: () => Promise<void>;
  }>,
): React.ReactNode {
  const text = useMessages(BAKES_MESSAGES).sellOuts;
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
    () => props.discarded(),
  );
  const left = props.board.products.filter(
    (product) =>
      (product.counterPieces ?? 0) > 0 && !kept.has(product.inventoryItemId),
  );
  return (
    <SideDrawer
      open={props.open}
      title={text.closeDayTitle}
      close={() => {
        setKept(new Set());
        setNotice(null);
        props.close();
      }}
    >
      <div className="side-drawer-body">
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
                <li
                  key={product.inventoryItemId}
                  className="bakes-close-day-row"
                >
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
      </div>
    </SideDrawer>
  );
}
