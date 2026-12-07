import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { OrderQr } from "./board-view";
import "./order-page-setup.css";

/**
 * The places of the Menu Designer start that open the shop's order page:
 * the QR order page on a customer's phone, and the order kiosk and the
 * table tablet, which are shop tablets that open it in kiosk mode
 * (`?kiosk=1`). Kiosk mode keeps no "usual" order and lets each customer
 * clear the screen for the next one; `?kiosk=0` ends it on a tablet. A
 * tablet opens the address once: the order page remembers the mode.
 */

export type OrderPagePlace = "kiosk" | "table" | "qr";

type SetupText = Readonly<{ address: string; steps: readonly string[] }>;

const MESSAGES = defineMessages({
  en: {
    places: {
      kiosk: {
        address: "Kiosk address",
        steps: [
          "Put a tablet on a stand near the door.",
          "Scan this code with the tablet's camera, or open the address on the tablet.",
          "Lock the tablet to its browser: Guided Access on an iPad, screen pinning on Android.",
        ],
      },
      table: {
        address: "Table tablet address",
        steps: [
          "Put a tablet on each table.",
          "Scan this code with each tablet's camera, or open the address on the tablet.",
          "Lock each tablet to its browser: Guided Access on an iPad, screen pinning on Android.",
        ],
      },
      qr: {
        address: "Order page address",
        steps: [
          "Print this code on table cards or on a sign in the window.",
          "Customers scan it with the camera of their phone. Your menu screens show the same code.",
        ],
      },
    } satisfies Record<OrderPagePlace, SetupText>,
    copy: "Copy address",
    copied: "Copied.",
    copyFailed: "Select the address and copy it.",
    open: "Open",
    noAddress:
      "Your order page has no address yet. Publish your menu items and choose a shop address in Menu items.",
    menuItems: "Choose menu items",
    done: "Done",
  },
  ja: {
    places: {
      kiosk: {
        address: "キオスクのアドレス",
        steps: [
          "入口近くのスタンドにタブレットを置きます。",
          "タブレットのカメラでこのコードを読み取るか、タブレットでアドレスを開きます。",
          "タブレットをブラウザに固定します。iPadはアクセスガイド、Androidは画面の固定を使います。",
        ],
      },
      table: {
        address: "テーブルのタブレットのアドレス",
        steps: [
          "各テーブルにタブレットを置きます。",
          "各タブレットのカメラでこのコードを読み取るか、タブレットでアドレスを開きます。",
          "各タブレットをブラウザに固定します。iPadはアクセスガイド、Androidは画面の固定を使います。",
        ],
      },
      qr: {
        address: "注文ページのアドレス",
        steps: [
          "このコードをテーブルカードや窓の掲示に印刷します。",
          "お客様はスマートフォンのカメラで読み取ります。メニュー画面にも同じコードが表示されます。",
        ],
      },
    },
    copy: "アドレスをコピー",
    copied: "コピーしました。",
    copyFailed: "アドレスを選択してコピーしてください。",
    open: "開く",
    noAddress:
      "注文ページのアドレスがまだありません。「メニュー項目」でメニュー項目を公開し、ショップのアドレスを選んでください。",
    menuItems: "メニュー項目を選ぶ",
    done: "完了",
  },
});

type CopyState = "idle" | "copied" | "failed";

export function OrderPageSetup(props: Readonly<{
  place: OrderPagePlace;
  /** The shop's order page; null while the shop has no address. */
  orderUrl: string | null;
  onMenuItems?: () => void;
  onDone: () => void;
}>): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const text = messages.places[props.place];
  const [copy, setCopy] = React.useState<CopyState>("idle");
  const address = props.orderUrl === null ? null : placeAddress(props.orderUrl, props.place);
  const copyAddress = (): void => {
    if (address === null) return;
    void navigator.clipboard.writeText(address).then(
      () => setCopy("copied"),
      () => setCopy("failed"),
    );
  };
  return <div className="order-page-setup">
    {address === null
      ? <p className="order-page-setup-missing">{messages.noAddress}</p>
      : <div className="order-page-setup-body">
        <div className="order-page-setup-code"><OrderQr url={address} /></div>
        <div className="order-page-setup-text">
          <ol>
            {text.steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
          <label className="order-page-setup-address">
            <span>{text.address}</span>
            <input readOnly value={address} onFocus={(event) => event.currentTarget.select()} />
          </label>
          <div className="order-page-setup-actions">
            <Button onClick={copyAddress}>{messages.copy}</Button>
            <a href={address} target="_blank" rel="noopener noreferrer">{messages.open}</a>
            {copy === "idle" ? null : <span role="status">{copy === "copied" ? messages.copied : messages.copyFailed}</span>}
          </div>
        </div>
      </div>}
    <footer className="order-page-setup-footer">
      {props.onMenuItems === undefined ? null : <Button onClick={props.onMenuItems}>{messages.menuItems}</Button>}
      <Button variant="primary" onClick={props.onDone}>{messages.done}</Button>
    </footer>
  </div>;
}

/** The address that a place opens: the order page, in kiosk mode on a shop tablet. */
function placeAddress(orderUrl: string, place: OrderPagePlace): string {
  if (place === "qr") return orderUrl;
  try {
    const url = new URL(orderUrl);
    url.searchParams.set("kiosk", "1");
    return url.toString();
  } catch {
    return `${orderUrl}${orderUrl.includes("?") ? "&" : "?"}kiosk=1`;
  }
}
