// Plan 108 phase 3: the options of a product in its drawer, after the recipe
// lines. Each option shows its price change, its cost change with its stock
// lines ("+210 ml Oat milk ¥63", "−210 ml Whole milk −¥42") and the change
// of the product's contribution. A line's cost has the sign of its effect on
// the total, as the cost change has.
import React from "react";
import type { CalculatedProductOption } from "@kiji-kinetics/kitchen-control-api";
import { formatSignedMoneyRounded as formatSignedMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { formatCostQuantity } from "./api";
import { COSTS_MESSAGES } from "./costs-messages";
import "./costs-option-rows.css";

export function CostsOptionRows(
  props: Readonly<{
    options: readonly CalculatedProductOption[];
    currency: string;
  }>,
): React.ReactNode {
  const text = useMessages(COSTS_MESSAGES);
  const words = text.bom;
  if (props.options.length === 0) return null;
  const { currency } = props;
  return (
    <div className="costs-bom-section costs-bom-options">
      <div className="costs-bom-list-header">
        <span>{words.options}</span>
      </div>
      <div className="costs-bom-rows">
        {props.options.map((option) => (
          <div
            key={`${option.groupId}:${option.optionId}`}
            className="costs-bom-option"
            data-option-id={option.optionId}
          >
            <div className="costs-bom-option-head">
              <span className="costs-bom-ing-meta">
                <span className="costs-bom-ing-name">{option.name}</span>
                <span className="costs-bom-ing-sub">{option.groupName}</span>
              </span>
              <span className="costs-bom-cost">
                {words.optionPrice(
                  formatSignedMinor(option.priceDeltaMinor, currency),
                )}
              </span>
            </div>
            {option.lines.length === 0 ? (
              <span className="costs-bom-ing-sub">{words.noStockChange}</span>
            ) : (
              <ul className="costs-bom-option-lines">
                {option.lines.map((line) => (
                  <li key={`${line.kind}:${line.inventoryItemId}`}>
                    <span>
                      {`${line.kind === "add" ? "+" : "−"}${formatCostQuantity(line.quantity, line.unit)} ${line.name}`}
                    </span>
                    <span
                      className={`costs-bom-cost ${line.costMinor === null ? "is-missing" : ""}`}
                    >
                      {line.costMinor === null
                        ? text.unpriced
                        : formatSignedMinor(
                            line.kind === "add"
                              ? line.costMinor
                              : -line.costMinor,
                            currency,
                          )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="costs-bom-option-totals">
              <span>
                {words.optionCost(
                  formatSignedMinor(option.costDeltaMinor, currency),
                )}
              </span>
              <strong
                className={
                  option.contributionDeltaMinor >= 0 ? "is-pos" : "is-neg"
                }
              >
                {words.optionContribution(
                  formatSignedMinor(option.contributionDeltaMinor, currency),
                )}
              </strong>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
