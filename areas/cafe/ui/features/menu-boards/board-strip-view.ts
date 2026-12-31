import React from "react";

const LEADING_EDGE = 0.35;

export type BoardStripView = Readonly<{
  box: React.RefObject<HTMLDivElement | null>;
  sectionId: string | null;
  show: (sectionId: string) => void;
  moved: () => void;
  held: () => void;
}>;

export function useBoardStrip(
  startSectionId: string | undefined,
  shown: boolean,
): BoardStripView {
  const box = React.useRef<HTMLDivElement>(null);
  const led = React.useRef(false);
  const [sectionId, setSectionId] = React.useState<string | null>(null);
  React.useLayoutEffect(() => {
    if (!shown || startSectionId === undefined) return;
    const start = (): void => {
      if (box.current !== null) moveTo(box.current, startSectionId, "instant");
    };
    led.current = true;
    start();
    setSectionId(startSectionId);
    void document.fonts.ready.then(start);
  }, [startSectionId, shown]);
  return {
    box,
    sectionId,
    show: (id) => {
      if (box.current === null) return;
      led.current = true;
      moveTo(box.current, id, "auto");
      setSectionId(id);
    },
    moved: () => {
      if (box.current !== null && !led.current)
        setSectionId(sectionAt(box.current));
    },
    held: () => {
      led.current = false;
    },
  };
}

function sectionsOf(box: HTMLElement): readonly HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>("[data-strip-section]")];
}

function moveTo(
  box: HTMLElement,
  sectionId: string,
  behavior: ScrollBehavior,
): void {
  const section = sectionsOf(box).find(
    (each) => each.dataset["stripSection"] === sectionId,
  );
  if (section !== undefined) box.scrollTo({ left: section.offsetLeft + 1, behavior });
}

function sectionAt(box: HTMLElement): string | null {
  const sections = sectionsOf(box);
  const atEnd = box.scrollLeft + box.clientWidth >= box.scrollWidth - 2;
  const edge = box.scrollLeft + box.clientWidth * LEADING_EDGE;
  const current = atEnd
    ? sections.at(-1)
    : sections.filter((section) => section.offsetLeft <= edge).at(-1);
  return current?.dataset["stripSection"] ?? null;
}
