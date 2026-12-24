import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import "../shop-form.css";

/**
 * The parts that the stock forms share: receive supplies, count or adjust
 * stock, and request production. The drawer of the stock item shows the form
 * in place of the item, so each form gives a drawer body and a drawer footer.
 */

/** A long form scrolls, so a new message at its foot comes into view. */
function showNotice(notice: HTMLDivElement | null): void {
  notice?.scrollIntoView({ block: "nearest" });
}

/** What stops the form, and the read of the stock that can clear it. */
export function StockFormNotice(
  props: Readonly<{
    message: string;
    /** Null when a new read of the stock does not help. */
    refresh: Readonly<{ label: string; read: () => void }> | null;
  }>,
): React.ReactNode {
  return (
    <div ref={showNotice} className="stock-form-notice">
      <p role="alert">{props.message}</p>
      {props.refresh === null ? null : (
        <Button onClick={props.refresh.read}>{props.refresh.label}</Button>
      )}
    </div>
  );
}

/** The item that the form changes, and its facts. */
export function StockFormContext(
  props: Readonly<{
    label: string;
    name: string;
    detail: string;
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <section className="stock-form-context" aria-label={props.label}>
      <div>
        <strong>{props.name}</strong>
        <span>{props.detail}</span>
      </div>
      {props.children}
    </section>
  );
}

/** A form that could not load: the reason, Close and Try again. */
export function StockFormRetry(
  props: Readonly<{ message: string; close: () => void; retry: () => void }>,
): React.ReactNode {
  const common = useMessages(COMMON_MESSAGES);
  return (
    <>
      <div className="side-drawer-body">
        <p className="stock-form-message" role="alert">
          {props.message}
        </p>
      </div>
      <footer className="side-drawer-footer">
        <Button onClick={props.close}>{common.close}</Button>
        <Button variant="primary" onClick={props.retry}>
          {common.tryAgain}
        </Button>
      </footer>
    </>
  );
}

/** A form whose change is done: what happened, and Done. */
export function StockFormDone(
  props: Readonly<{ close: () => void; children: React.ReactNode }>,
): React.ReactNode {
  const commerce = useMessages(COMMERCE_MESSAGES);
  return (
    <>
      <div className="side-drawer-body">{props.children}</div>
      <footer className="side-drawer-footer">
        <Button variant="primary" onClick={props.close}>
          {commerce.done}
        </Button>
      </footer>
    </>
  );
}

/**
 * Cancel, or Discard changes once the person tried to leave the form with
 * unsaved changes.
 */
export function StockFormCancel(
  props: Readonly<{
    discard: boolean;
    discardChanges: () => void;
    close: () => void;
    label?: string;
  }>,
): React.ReactNode {
  const common = useMessages(COMMON_MESSAGES);
  const commerce = useMessages(COMMERCE_MESSAGES);
  return props.discard ? (
    <Button variant="danger" onClick={props.discardChanges}>
      {commerce.discardChanges}
    </Button>
  ) : (
    <Button onClick={props.close}>{props.label ?? common.cancel}</Button>
  );
}

/** One choice of a list in a stock form. */
export function stockSelectItem(
  item: Readonly<{ value: string; label: string }>,
): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}
