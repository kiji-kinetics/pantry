import React from "react";
import { Link } from "react-router";
import { readReceiptContext } from "./requests";
import type { InventoryReceiptContext } from "@kiji-kinetics/kitchen-control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES } from "./stock-messages";

type Props = Readonly<{
  organisationId: string;
  positionId: string;
  purchasingHref: string;
}>;
type State =
  | Readonly<{ kind: "loading" }>
  | Readonly<{
      kind: "ready";
      purchases: InventoryReceiptContext["purchases"];
    }>;

export class InventoryPurchases extends React.Component<Props, State> {
  state: State = { kind: "loading" };
  private controller = new AbortController();
  componentDidMount() {
    void this.load();
  }
  componentWillUnmount() {
    this.controller.abort();
  }
  async load() {
    try {
      const context = await readReceiptContext(
        this.props.organisationId,
        this.props.positionId,
      );
      if (!this.controller.signal.aborted)
        this.setState({ kind: "ready", purchases: context.purchases });
    } catch {
      if (!this.controller.signal.aborted)
        this.setState({ kind: "ready", purchases: { kind: "unavailable" } });
    }
  }
  render(): React.ReactNode {
    const text = STOCK_MESSAGES[portalLanguage()].purchases;
    return (
      <>
        <h3>{text.title}</h3>
        {this.state.kind === "loading" ? (
          <p role="status">{text.loading}</p>
        ) : this.state.purchases.kind === "unavailable" ? (
          <p>{text.unavailable}</p>
        ) : !this.state.purchases.purchasing ? (
          <p>
            {text.off}{" "}
            <Link to={this.props.purchasingHref}>{text.openSetup}</Link>
          </p>
        ) : this.state.purchases.entries.length === 0 ? (
          <p>{text.none}</p>
        ) : (
          <ul className="stock-linked-records">
            {this.state.purchases.entries.map(renderPurchase)}
          </ul>
        )}
      </>
    );
  }
}

function renderPurchase(
  purchase: Variant<
    InventoryReceiptContext["purchases"],
    "ready"
  >["entries"][number],
) {
  const language = portalLanguage();
  const { stockQuantity } = COMMERCE_MESSAGES[language];
  return (
    <li key={purchase.id}>
      <strong>{purchase.supplier}</strong>
      <span>
        {STOCK_MESSAGES[language].purchases.receivedOf(
          stockQuantity(purchase.received),
          stockQuantity(purchase.required),
        )}
      </span>
      <small>{purchase.id}</small>
    </li>
  );
}
