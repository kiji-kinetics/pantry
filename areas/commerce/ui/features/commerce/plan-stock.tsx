import type { PlanIngredientsView } from "@kiji-kinetics/kitchen-control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { useLatestRead } from "@kiji-kinetics/ui/use-latest-read";
import React from "react";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { readPlanIngredients } from "./requests";

const TYPING_PAUSE_MS = 400;

const MESSAGES = defineMessages({
  en: {
    short: "Not enough stock",
    line: (needed: string, inStock: string | null) =>
      `Needs ${needed} · ${inStock === null ? "no stock record" : `${inStock} in stock`}`,
    missing: (quantity: string) => `${quantity} short`,
    withAccepted: "The requests that the kitchen accepted count too.",
    notAll: "The ingredients of some requests could not be counted.",
    enough: "The stock is enough for this plan.",
    notChecked: "The ingredients could not be checked.",
  },
  ja: {
    short: "在庫が足りない材料",
    line: (needed, inStock) =>
      `必要 ${needed} · ${inStock === null ? "在庫の記録なし" : `在庫 ${inStock}`}`,
    missing: (quantity) => `${quantity} 不足`,
    withAccepted: "受付済みの依頼の分も含みます。",
    notAll: "一部の依頼は材料を計算できませんでした。",
    enough: "この計画の材料は在庫で足ります。",
    notChecked: "材料の在庫を確認できませんでした。",
  },
});

type Text = (typeof MESSAGES)["en"];

export type ReadPlanIngredients = typeof readPlanIngredients;

type Props = Readonly<{
  organisationId: string;
  locationId: string;
  version: string;
  read?: ReadPlanIngredients;
}>;

export function PlanStock({
  organisationId,
  locationId,
  version,
  read = readPlanIngredients,
}: Props): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { quantity } = useMessages(COMMERCE_MESSAGES);
  const readNow = React.useCallback(
    (signal: AbortSignal) => read(organisationId, locationId, signal),
    [read, organisationId, locationId],
  );
  const { read: latest } = useLatestRead(readNow, {
    reloadOn: useAfterPause(version),
  });
  if (latest.kind === "loading") return null;
  if (latest.kind === "failed" || latest.stale)
    return <p className="production-plan-note">{text.notChecked}</p>;
  const { checked, countedAll, short } = latest.value;
  if (short.length === 0)
    return countedAll ? (
      checked > 0 && <p className="production-plan-note">{text.enough}</p>
    ) : (
      <p className="production-plan-note">{text.notAll}</p>
    );
  return (
    <section className="production-plan-short" aria-label={text.short}>
      <h3>{text.short}</h3>
      <ul className="production-plan-lines">
        {short.map(shortLine.bind(null, text, quantity))}
      </ul>
      <p className="production-plan-note">
        {text.withAccepted}
        {countedAll ? "" : ` ${text.notAll}`}
      </p>
    </section>
  );
}

function useAfterPause(version: string): string {
  const [settled, setSettled] = React.useState(version);
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(version);
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [version]);
  return settled;
}

function shortLine(
  text: Text,
  quantity: (typeof COMMERCE_MESSAGES)["en"]["quantity"],
  line: PlanIngredientsView["short"][number],
): React.ReactNode {
  const shown = (amount: string): string =>
    quantity(
      Number(amount).toLocaleString("en-US", { maximumFractionDigits: 6 }),
      line.unit,
    );
  return (
    <li key={line.inventoryItemId}>
      <span className="production-plan-name">
        <strong>{line.item}</strong>
        <span>
          {text.line(
            shown(line.needed),
            line.inStock === null ? null : shown(line.inStock),
          )}
        </span>
      </span>
      <strong className="production-plan-missing">
        {text.missing(shown(line.missing))}
      </strong>
    </li>
  );
}
