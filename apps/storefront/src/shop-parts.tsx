import React from "react";

const FONT_STYLESHEET_ID = "shop-fonts";
const FONT_STYLESHEET =
  "https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Noto+Serif+JP:wght@400;500&display=swap";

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
  current?: boolean;
}>;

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
