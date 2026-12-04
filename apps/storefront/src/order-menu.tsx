// The menu of a shop's QR order page: the shop's name, a bar of its menu
// sections and each section's items. The shop writes every name, text and
// photograph, so a section works with one item or many, with photographs or
// without. A phone lists the items as rows; a wide screen shows a grid.
import React from "react";
import { QuantityStepper } from "./storefront-basket.tsx";
import { SectionBar, useShopFonts } from "./shop-parts.tsx";
import type { ShopHoursNotice } from "./shop-hours-status.ts";
import type { CafeInterfaceCopy } from "./storefront-types.ts";

type OrderMenuItem = Readonly<{
  id: string;
  title: string;
  description: string;
  imageUrl: string | undefined;
  imageAlt: string;
  price: string;
  quantity: number;
  available: boolean;
  modifiers: React.ReactNode;
}>;

export type OrderMenuSection = Readonly<{
  anchor: string;
  name: string;
  countLabel: string;
  items: readonly OrderMenuItem[];
}>;

type ItemControls = Readonly<{
  copy: CafeInterfaceCopy;
  onIncrease: React.MouseEventHandler<HTMLButtonElement>;
  onDecrease: React.MouseEventHandler<HTMLButtonElement>;
}>;

type OrderMenuProps = ItemControls &
  Readonly<{
    shopName: string;
    /** The shop's hours today, or closed until its next opening (Plan 102). */
    hours: ShopHoursNotice | undefined;
    sections: readonly OrderMenuSection[];
    orderStatus?: Readonly<{ href: string; label: string }>;
    cart: Readonly<{
      count: number;
      total: string;
      open: boolean;
      onOpen: () => void;
    }>;
  }>;

export function OrderMenu(props: OrderMenuProps): React.ReactNode {
  useShopFonts();
  const { copy, cart } = props;
  const current = useCurrentSection(props.sections);
  return (
    <section
      aria-labelledby="cafe-order-heading"
      className="cafe-menu order-menu"
    >
      <header className="patisserie-masthead order-menu-masthead">
        <h1 id="cafe-order-heading" tabIndex={-1}>
          {props.shopName}
        </h1>
        <p
          className="order-menu-status"
          data-closed={props.hours?.open === false ? "" : undefined}
        >
          <span aria-hidden="true" />
          {props.hours?.text ?? copy.pickupOpen}
        </p>
      </header>
      <SectionBar
        label={copy.categoryNavigationLabel}
        links={[
          ...props.sections.map((section) => ({
            href: `#${section.anchor}`,
            label: section.name,
            current: section.anchor === current,
          })),
          ...(props.orderStatus === undefined ? [] : [props.orderStatus]),
        ]}
        cartOpen={cart.open}
        onOpenCart={cart.onOpen}
      >
        {cart.count === 0 ? (
          copy.basketHeading
        ) : (
          <>
            <span className="order-menu-count">{cart.count}</span>
            {copy.viewOrder}
            <span>{cart.total}</span>
          </>
        )}
      </SectionBar>
      {props.sections.map((section) => (
        <OrderMenuSectionView
          key={section.anchor}
          section={section}
          copy={copy}
          onIncrease={props.onIncrease}
          onDecrease={props.onDecrease}
        />
      ))}
    </section>
  );
}

function OrderMenuSectionView(
  props: ItemControls & Readonly<{ section: OrderMenuSection }>,
): React.ReactNode {
  const { section, ...controls } = props;
  const headingId = `${section.anchor}-heading`;
  const [only, ...others] = section.items;
  // One item alone leaves a hole in the grid, so it gets the full width.
  const feature = only !== undefined && others.length === 0;
  return (
    <section
      className={
        feature ? "order-menu-section order-menu-feature" : "order-menu-section"
      }
      id={section.anchor}
      aria-labelledby={headingId}
    >
      <div className="order-menu-heading">
        <h2 id={headingId}>{section.name}</h2>
        <span>{section.countLabel}</span>
      </div>
      <div
        className={
          section.items.some((item) => item.imageUrl !== undefined)
            ? "order-menu-grid order-menu-grid-photos"
            : "order-menu-grid"
        }
      >
        {section.items.map((item) => (
          <OrderMenuItemView
            key={item.id}
            item={item}
            // The heading over a lone item often is the item's name.
            titleShown={!feature || item.title !== section.name}
            {...controls}
          />
        ))}
      </div>
    </section>
  );
}

function OrderMenuItemView(
  props: ItemControls & Readonly<{ item: OrderMenuItem; titleShown: boolean }>,
): React.ReactNode {
  const { item, copy } = props;
  return (
    <article
      className="order-menu-item"
      data-sold-out={item.available ? undefined : ""}
      id={item.id}
    >
      {item.imageUrl === undefined ? null : (
        <img
          className="order-menu-photo"
          src={item.imageUrl}
          alt={item.imageAlt}
          width={720}
          height={540}
          loading="lazy"
        />
      )}
      <div className="order-menu-copy">
        <h3 className={props.titleShown ? undefined : "sr-only"}>
          {item.title}
        </h3>
        {item.description.length === 0 ? null : <p>{item.description}</p>}
        {item.modifiers}
      </div>
      <span className="order-menu-price">{item.price}</span>
      <div className="order-menu-control">
        {item.available ? (
          <QuantityStepper
            itemKey={item.id}
            label={item.title}
            addVisibleLabel={copy.addAction}
            addLabel={`${copy.addOne} ${item.title}`}
            removeLabel={`${copy.removeOne} ${item.title}`}
            selectedLabel={copy.selected}
            value={item.quantity}
            minimum={0}
            maximum={12}
            onDecrease={props.onDecrease}
            onIncrease={props.onIncrease}
          />
        ) : (
          <span className="patisserie-sold-out">{copy.soldOut}</span>
        )}
      </div>
    </article>
  );
}

/**
 * The anchor of the section that the buyer reads: the last one whose start
 * passed the upper third of the screen, or the last section at the end of
 * the page, where a short section cannot reach that line.
 */
function useCurrentSection(
  sections: readonly OrderMenuSection[],
): string | undefined {
  const anchors = sections.map((section) => section.anchor).join(" ");
  const [current, setCurrent] = React.useState(sections[0]?.anchor);
  React.useEffect(() => {
    let frame = 0;
    const read = (): void => {
      frame = 0;
      const names = anchors.split(" ");
      const page = document.documentElement;
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= page.scrollHeight - 2;
      const passed = names.filter((name) => {
        const top = document.getElementById(name)?.getBoundingClientRect().top;
        return top !== undefined && top <= window.innerHeight / 3;
      });
      setCurrent(atEnd ? names.at(-1) : (passed.at(-1) ?? names[0]));
    };
    const schedule = (): void => {
      if (frame === 0) frame = window.requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [anchors]);
  return current;
}
