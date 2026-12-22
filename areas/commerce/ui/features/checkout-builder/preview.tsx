// The preview of the checkout builder: the shop's own page in a frame, with a
// design that no profile has yet (`checkout-preview.tsx` of the storefront).
import React from "react";
import type { CheckoutDesign } from "@kiji-kinetics/commerce-contracts/checkout-design";
import { isRecord } from "@kiji-kinetics/std";
import { useMessages } from "@kiji-kinetics/ui/language";
import { SegmentedChoice } from "@kiji-kinetics/ui/index";

import { BUILDER_MESSAGES } from "./builder-messages";

type PreviewView = "checkout" | "order";
type PreviewSize = "desktop" | "phone";

/** The page has its real size, and the frame is drawn smaller. */
const FRAME_SIZE: Readonly<
  Record<PreviewSize, Readonly<{ width: number; height: number }>>
> = {
  desktop: { width: 1200, height: 860 },
  phone: { width: 390, height: 760 },
};

export function CheckoutPreview(
  props: Readonly<{ shopUrl: string | null; design: CheckoutDesign }>,
): React.ReactNode {
  const text = useMessages(BUILDER_MESSAGES);
  const [view, setView] = React.useState<PreviewView>("checkout");
  const [size, setSize] = React.useState<PreviewSize>("desktop");
  const [room, setRoom] = React.useState(0);
  const frame = React.useRef<HTMLIFrameElement>(null);
  const address = previewAddress(props.shopUrl);
  const { design } = props;

  const observeRoom = React.useCallback((element: HTMLDivElement | null) => {
    if (element === null) return;
    const observer = new ResizeObserver(() => setRoom(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (address === null) return;
    const send = (): void =>
      frame.current?.contentWindow?.postMessage(
        { type: "kiji.checkout-preview", view, design },
        address.origin,
      );
    // The page says when it can take a design; a later change goes at once.
    const receive = (event: MessageEvent<unknown>): void => {
      if (
        event.source === frame.current?.contentWindow &&
        event.origin === address.origin &&
        isRecord(event.data) &&
        event.data.type === "kiji.checkout-preview.ready"
      )
        send();
    };
    window.addEventListener("message", receive);
    send();
    return () => window.removeEventListener("message", receive);
  }, [address?.href, design, view]);

  if (address === null)
    return <p className="checkout-builder-empty">{text.noPreview}</p>;
  const { width, height } = FRAME_SIZE[size];
  const scale = room === 0 ? 0 : Math.min(1, room / width);
  return (
    <section aria-label={text.preview} className="checkout-builder-preview">
      <div className="checkout-builder-preview-bar">
        <SegmentedChoice
          label={text.previewPage}
          size="sm"
          value={view}
          options={[
            { value: "checkout", label: text.checkout },
            { value: "order", label: text.thankYou },
          ]}
          onChange={setView}
        />
        <SegmentedChoice
          label={text.previewSize}
          size="sm"
          value={size}
          options={[
            { value: "desktop", label: text.desktop },
            { value: "phone", label: text.phone },
          ]}
          onChange={setSize}
        />
      </div>
      <div ref={observeRoom} className="checkout-builder-room">
        <div
          className="checkout-builder-frame"
          style={{
            blockSize: Math.round(height * scale),
            inlineSize: Math.round(width * scale),
          }}
        >
          <iframe
            ref={frame}
            title={text.preview}
            src={address.href}
            width={width}
            height={height}
            style={{ scale: String(scale) }}
          />
        </div>
      </div>
      <p className="checkout-builder-note">{text.previewNote}</p>
    </section>
  );
}

function previewAddress(shopUrl: string | null): URL | null {
  if (shopUrl === null || !URL.canParse(shopUrl)) return null;
  const address = new URL(shopUrl);
  address.searchParams.set("checkout-preview", "1");
  return address;
}
