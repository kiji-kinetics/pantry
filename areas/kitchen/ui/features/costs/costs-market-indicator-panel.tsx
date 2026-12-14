import React from "react";
import {
  suggestMarketIndicatorsForItem,
  type CalculatedSupplyUsage,
  type MarketIndicatorItem,
  type SupplyCostItem,
} from "@kiji-kinetics/kitchen-control-api";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  Button,
  CrmTag,
  Select,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import {
  linkSupplyMarketIndicator,
  readJapanMarketIndicatorsCatalog,
  unlinkSupplyMarketIndicator,
} from "./api";
import { COSTS_MESSAGES, COST_UNIT_NAMES } from "./costs-messages";

type LinkAction =
  | Readonly<{ kind: "link"; indicatorId: string }>
  | Readonly<{ kind: "unlink" }>;

/**
 * Japan indicator ingredient price picker & benchmark section inside the
 * supply drawer (Plan 140). Lets operators link an unpriced stock item to a
 * curated Japan market indicator, or inspect the market band beside a real
 * supplier pack price.
 */
export function CostsMarketIndicatorPanel(
  props: Readonly<{
    organisationId: string;
    open: boolean;
    item: SupplyCostItem;
    usage: CalculatedSupplyUsage | null;
    canEdit: boolean;
    currency: string;
    onChanged: () => Promise<void> | void;
  }>,
): React.ReactNode {
  const { organisationId, open, item, usage, canEdit, currency } = props;
  const language = useLanguage();
  const text = useMessages(COSTS_MESSAGES);
  const words = text.lots.marketIndicator;
  const unitNames = useMessages(COST_UNIT_NAMES);

  const linked = usage?.marketIndicator ?? null;
  const visible =
    currency.toUpperCase() === "JPY" || linked !== null;

  const readCatalog = React.useCallback(
    (signal: AbortSignal) =>
      open && visible && canEdit
        ? readJapanMarketIndicatorsCatalog(
            organisationId,
            item.baseUnit,
            signal,
          )
        : Promise.resolve(null),
    [open, visible, canEdit, organisationId, item.baseUnit],
  );
  const { read: catalogRead } = useLatestRead(readCatalog);

  const mutate = useMutation(
    (action: LinkAction, idempotencyKey: string, itemId: string) =>
      action.kind === "link"
        ? linkSupplyMarketIndicator(
            organisationId,
            itemId,
            action.indicatorId,
            idempotencyKey,
          )
        : unlinkSupplyMarketIndicator(organisationId, itemId, idempotencyKey),
    () => props.onChanged(),
  );

  if (!visible) return null;

  const catalogItems: readonly MarketIndicatorItem[] =
    catalogRead.kind === "ready" && catalogRead.value !== null
      ? catalogRead.value.items
      : [];

  const suggested = suggestMarketIndicatorsForItem(
    item.name,
    item.baseUnit,
    catalogItems,
    3,
  );
  const suggestedIds = new Set(suggested.map((entry) => entry.indicatorId));
  const ordered = [
    ...suggested,
    ...catalogItems.filter((entry) => !suggestedIds.has(entry.indicatorId)),
  ];

  const labelOf = (entry: MarketIndicatorItem): string => {
    const baseName = language === "ja" ? entry.nameJa : entry.nameEn;
    const rate =
      entry.medianJpyPerDisplayUnit !== null
        ? ` (${words.median(
            formatMoneyMinor(entry.medianJpyPerDisplayUnit, "JPY"),
            unitNames[entry.displayUnit],
          )})`
        : "";
    const prefix = suggestedIds.has(entry.indicatorId)
      ? `[${words.suggested}] `
      : "";
    return `${prefix}${baseName}${rate}`;
  };

  const selectItems = ordered.map((entry) => ({
    value: entry.indicatorId,
    label: labelOf(entry),
  }));
  const linkState = mutate.state(item.id);
  const busy = linkState.kind === "running";
  const isFallbackActive = usage?.costSource === "market_indicator";

  const deltaText =
    linked?.change30dBps != null
      ? words.delta30d(
          `${linked.change30dBps > 0 ? "+" : ""}${(linked.change30dBps / 100).toFixed(1)}`,
        )
      : null;

  return (
    <div className="costs-bom-section">
      <div className="costs-bom-list-header">
        <span>{words.heading}</span>
        {linked !== null ? (
          <span className="costs-market-indicator-tags">
            <CrmTag tone={isFallbackActive ? "info" : "neutral"}>
              {isFallbackActive ? words.activeBadge : words.benchmarkBadge}
            </CrmTag>
            {linked.stale ? (
              <CrmTag tone="warning">{words.staleBadge}</CrmTag>
            ) : null}
          </span>
        ) : (
          <span>{words.unlinked}</span>
        )}
      </div>

      {linked !== null ? (
        <div className="costs-market-indicator-summary">
          <div className="costs-market-indicator-name">
            <strong>{language === "ja" ? linked.nameJa : linked.nameEn}</strong>
            {linked.medianJpyPerDisplayUnit !== null ? (
              <span>
                {words.median(
                  formatMoneyMinor(linked.medianJpyPerDisplayUnit, "JPY"),
                  unitNames[linked.displayUnit],
                )}
              </span>
            ) : (
              <span>{words.noQuotesYet}</span>
            )}
          </div>
          {linked.p25JpyPerDisplayUnit !== null &&
          linked.p75JpyPerDisplayUnit !== null ? (
            <div className="costs-market-indicator-meta">
              <span>
                {words.band(
                  formatMoneyMinor(linked.p25JpyPerDisplayUnit, "JPY"),
                  formatMoneyMinor(linked.p75JpyPerDisplayUnit, "JPY"),
                  unitNames[linked.displayUnit],
                )}
              </span>
              <span>
                {words.samples(linked.sampleCount, linked.sourceCount)}
              </span>
              {deltaText !== null ? <span>{deltaText}</span> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {canEdit ? (
        <div className="costs-market-indicator-controls">
          <Select.Root
            items={selectItems}
            value={linked?.indicatorId ?? null}
            disabled={busy || selectItems.length === 0}
            onValueChange={(nextValue) => {
              if (
                typeof nextValue === "string" &&
                nextValue.length > 0 &&
                nextValue !== linked?.indicatorId
              ) {
                void mutate.run(item.id, {
                  kind: "link",
                  indicatorId: nextValue,
                });
              }
            }}
          >
            <Select.Trigger
              size="sm"
              aria-label={words.selectLabel(item.name)}
            >
              <Select.Value placeholder={words.placeholder} />
            </Select.Trigger>
            <Select.Popup>
              {selectItems.map((option) => (
                <Select.Item key={option.value} value={option.value}>
                  {option.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
          {linked !== null ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void mutate.run(item.id, { kind: "unlink" })}
            >
              {busy ? words.saving : words.unlink}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
