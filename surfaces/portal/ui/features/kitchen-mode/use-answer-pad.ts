import React from "react";

type PadAnswer = "allow" | "refuse";
type TakeAnswer = (answer: PadAnswer) => void;

export type AnswerPad = Readonly<{
  used: boolean;
  takes: (take: TakeAnswer | null) => void;
}>;

const KEYS: ReadonlyMap<string, PadAnswer> = new Map([
  ["ArrowLeft", "allow"],
  ["ArrowUp", "allow"],
  ["PageUp", "allow"],
  ["ArrowRight", "refuse"],
  ["ArrowDown", "refuse"],
  ["PageDown", "refuse"],
]);

export function useAnswerPad(
  screen: React.RefObject<HTMLElement | null>,
): AnswerPad {
  const [used, setUsed] = React.useState(false);
  const awake = React.useRef(false);
  const taker = React.useRef<TakeAnswer | null>(null);
  React.useEffect(() => {
    const pressed = (event: KeyboardEvent): void => {
      const answer = KEYS.get(event.key);
      if (answer === undefined || !isForScreen(event, screen.current)) return;
      if (taker.current !== null) event.preventDefault();
      if (event.repeat) return;
      if (awake.current) {
        taker.current?.(answer);
        return;
      }
      awake.current = true;
      setUsed(true);
    };
    window.addEventListener("keydown", pressed);
    return () => window.removeEventListener("keydown", pressed);
  }, [screen]);
  const takes = React.useCallback((take: TakeAnswer | null) => {
    taker.current = take;
  }, []);
  return React.useMemo(() => ({ used, takes }), [used, takes]);
}

function isForScreen(
  { target, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent,
  screen: HTMLElement | null,
): boolean {
  return (
    !(altKey || ctrlKey || metaKey || shiftKey) &&
    (target === document.body ||
      (target instanceof Node && screen?.contains(target) === true))
  );
}
