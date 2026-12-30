import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useMessages } from "@kiji-kinetics/ui/language";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import "../shop-form.css";

function showNotice(notice: HTMLDivElement | null): void {
  notice?.scrollIntoView({ block: "nearest" });
}

export function StockFormNotice(
  props: Readonly<{
    message: string;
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

export function stockSelectItem(
  item: Readonly<{ value: string; label: string }>,
): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}
