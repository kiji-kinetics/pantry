import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { OldNote } from "@kiji-kinetics/ui/charts";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { readSellOuts } from "./requests";
import { lastSellOut } from "./sell-out-words";
import { useTodayBoard } from "./today-bakes";

const DAYS = 7;

const MESSAGES = defineMessages({
  en: {
    onCounter: "On the counter",
    ofLevel: (counter: number, level: number) => `${counter} of ${level}`,
    notCounted: "Not counted",
    lastSoldOut: "Last sold out",
    reading: "Reading…",
    notInDays: (days: number) => `Not in the last ${days} days`,
    notRead: "Could not be read",
  },
  ja: {
    onCounter: "店頭の在庫",
    ofLevel: (counter, level) => `${counter} / ${level}`,
    notCounted: "未計数",
    lastSoldOut: "最後の売り切れ",
    reading: "読み込み中…",
    notInDays: (days) => `過去${days}日間はありません`,
    notRead: "読み込めませんでした",
  },
});

export function TodayBakeFacts(
  props: Readonly<{ organisationId: string; inventoryItemId: string }>,
): React.ReactNode {
  const { loaded } = useTodayBoard();
  const text = useMessages(MESSAGES);
  if (loaded.kind !== "ready") return null;
  const level = loaded.value.levels.find(
    ({ inventoryItemId }) => inventoryItemId === props.inventoryItemId,
  );
  if (level === undefined) return null;
  return (
    <>
      <div>
        <dt>{text.onCounter}</dt>
        <dd>
          {level.counterPieces === null
            ? text.notCounted
            : text.ofLevel(level.counterPieces, level.levelPieces)}{" "}
          {loaded.oldSince === null ? null : (
            <OldNote since={loaded.oldSince} />
          )}
        </dd>
      </div>
      <div>
        <dt>{text.lastSoldOut}</dt>
        <dd>
          <LastSoldOut {...props} />
        </dd>
      </div>
    </>
  );
}

function LastSoldOut({
  organisationId,
  inventoryItemId,
}: React.ComponentProps<typeof TodayBakeFacts>): React.ReactNode {
  const text = useMessages(MESSAGES);
  const read = React.useCallback(
    (signal: AbortSignal) => readSellOuts(organisationId, DAYS, signal),
    [organisationId],
  );
  const { read: report } = useLatestRead(read);
  if (report.kind === "loading") return text.reading;
  if (report.kind === "failed") return text.notRead;
  const { products, timeZone } = report.value;
  const sellOuts = products
    .filter((product) => product.inventoryItemId === inventoryItemId)
    .flatMap((product) => product.sellOuts);
  return lastSellOut(sellOuts, timeZone) ?? text.notInDays(DAYS);
}
