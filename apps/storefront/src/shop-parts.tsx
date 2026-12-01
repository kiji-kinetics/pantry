// The parts that the shop site (shop.kiji.sh) and the QR order pages share:
// their fonts, the section bar and the cart drawer.
import React from "react";

const FONT_STYLESHEET_ID = "shop-fonts";
const FONT_STYLESHEET =
  "https://fonts.googleapis.com/css2?family=Caveat:wght@500&family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Noto+Serif+JP:wght@400;500&display=swap";

/** The fonts load only on a shop's own pages, not on the Nuki demo. */
export function useShopFonts(): void {
  React.useEffect(() => {
    if (document.getElementById(FONT_STYLESHEET_ID) !== null) return;
    const link = document.createElement("link");
    link.id = FONT_STYLESHEET_ID;
    link.rel = "stylesheet";
    link.href = FONT_STYLESHEET;
    document.head.append(link);
  }, []);
}

export type SectionBarLink = Readonly<{
  href: string;
  label: string;
  /** The section that the buyer reads now. */
  current?: boolean;
}>;

/**
 * The bar of section links. It stays at the top of the screen once the
 * masthead scrolls away, with the cart at its end; the children are the
 * text of the cart button.
 */
export function SectionBar(
  props: Readonly<{
    label: string;
    links: readonly SectionBarLink[];
    cartOpen: boolean;
    onOpenCart: () => void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const row = useScrollEdges<HTMLDivElement>(props.links.length);
  const current = props.links.find((link) => link.current === true)?.href;
  // The row follows the buyer, so the current link is in view on a phone.
  React.useEffect(() => {
    const element = row.current;
    const link = element?.querySelector<HTMLElement>("[aria-current]");
    if (element === null || link === null || link === undefined) return;
    const left =
      link.getBoundingClientRect().left -
      element.getBoundingClientRect().left +
      element.scrollLeft;
    element.scrollTo({ left: left - element.clientWidth * 0.2 });
  }, [current, row]);
  return (
    <nav className="patisserie-sections" aria-label={props.label}>
      <div className="patisserie-sections-links" ref={row}>
        {props.links.map((link) => (
          <a
            key={link.href}
            href={link.href}
            aria-current={link.current === true ? "true" : undefined}
          >
            {link.label}
          </a>
        ))}
      </div>
      <button
        type="button"
        className="patisserie-sections-cart"
        aria-haspopup="dialog"
        aria-expanded={props.cartOpen}
        onClick={props.onOpenCart}
      >
        {props.children}
      </button>
    </nav>
  );
}

/**
 * Marks a scrolling row with `data-more-before` and `data-more-after` while
 * content lies past that edge. On a phone the section links scroll under the
 * cart button, and the stylesheet fades each marked edge, so a link that is
 * out of view still shows that it is there. `itemCount` re-measures the row
 * when a section appears or goes.
 */
function useScrollEdges<T extends HTMLElement>(
  itemCount: number,
): React.RefObject<T | null> {
  const row = React.useRef<T>(null);
  React.useEffect(() => {
    const element = row.current;
    if (element === null) return;
    const mark = (): void => {
      const end = element.scrollWidth - element.clientWidth;
      element.toggleAttribute("data-more-before", element.scrollLeft > 1);
      element.toggleAttribute("data-more-after", element.scrollLeft < end - 1);
    };
    mark();
    element.addEventListener("scroll", mark, { passive: true });
    const resize = new ResizeObserver(mark);
    resize.observe(element);
    return () => {
      element.removeEventListener("scroll", mark);
      resize.disconnect();
    };
  }, [itemCount]);
  return row;
}

type CartDrawerProps = Readonly<{
  open: boolean;
  label: string;
  closeLabel: string;
  onClose: () => void;
  children: React.ReactNode;
}>;

/**
 * Makes everything outside `element` inert: each sibling of `element` and of
 * each of its ancestors up to <body>. Live regions stay as they are, so a
 * status message still reaches a screen reader. Returns the undo.
 */
function inertOutside(element: HTMLElement): () => void {
  const made: HTMLElement[] = [];
  for (
    let node: HTMLElement | null = element;
    node !== null && node !== document.body;
    node = node.parentElement
  ) {
    for (const sibling of node.parentElement?.children ?? []) {
      if (
        sibling === node ||
        !(sibling instanceof HTMLElement) ||
        sibling.inert ||
        sibling.matches("[role='status'], [aria-live]")
      ) {
        continue;
      }
      sibling.inert = true;
      made.push(sibling);
    }
  }
  return () => {
    for (const sibling of made) sibling.inert = false;
  };
}

/**
 * The cart as a drawer (in the manner of shadcn/ui's Drawer): it slides in
 * from the right on a wide screen and up from the bottom on a phone. Escape,
 * the close button or a click on the shade closes it, and focus goes back
 * to the control that opened it.
 */
export function CartDrawer(props: CartDrawerProps): React.ReactNode {
  const panel = React.useRef<HTMLDivElement>(null);
  const { open, onClose } = props;
  React.useEffect(() => {
    if (!open) return;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    panel.current?.focus();
    // aria-modal alone leaves the page focusable: Tab walked out of the
    // drawer to the links behind the shade. The page goes inert instead.
    // The drawer's own root holds the shade, which must stay clickable.
    const drawer = panel.current?.parentElement ?? null;
    const restorePage = drawer === null ? () => {} : inertOutside(drawer);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      restorePage();
      opener?.focus();
    };
  }, [open, onClose]);
  return (
    <div
      className="patisserie-drawer"
      data-state={open ? "open" : "closed"}
      inert={!open}
    >
      <div
        className="patisserie-drawer-shade"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={panel}
        className="patisserie-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        tabIndex={-1}
      >
        <span className="patisserie-drawer-handle" aria-hidden="true" />
        <button
          type="button"
          className="patisserie-drawer-close"
          aria-label={props.closeLabel}
          onClick={onClose}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M2 2l10 10M12 2 2 12"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </button>
        {props.children}
      </div>
    </div>
  );
}
