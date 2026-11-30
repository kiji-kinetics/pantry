import { joinClasses } from "./class-name";
import { PurinIcon, PurinMark } from "./purin-mark";
import { PURIN_MARK_MONO } from "./purin-mark-mono-path";
import "./pantry-mark.css";

/**
 * The Purin cat mark for Pantry and Sous Chef: the brand in the sidebar, on
 * the sign-in page and on the policy pages, and the avatar of the agent. The
 * cat is dark, so a light surface shows the bare mark and a dark surface
 * shows the mark on its cream tile. The Portal theme on the document element
 * picks one, so a theme change needs no render. `className` sizes both;
 * without one, the mark fills its box.
 *
 * `tone="mono"` draws the cat alone in one colour, the colour of the text, so
 * one drawing serves both themes.
 */
export function PantryMark(props: {
  readonly className?: string;
  readonly tone?: "colour" | "mono";
}): React.ReactNode {
  if (props.tone === "mono") {
    return (
      <svg
        className={joinClasses("pantry-mark", props.className)}
        viewBox={PURIN_MARK_MONO.viewBox}
        aria-hidden="true"
        focusable="false"
      >
        <path fill="currentColor" fillRule="evenodd" d={PURIN_MARK_MONO.path} />
      </svg>
    );
  }
  return (
    <>
      <PurinMark
        className={joinClasses(
          "pantry-mark pantry-mark-on-light",
          props.className,
        )}
      />
      <PurinIcon
        className={joinClasses(
          "pantry-mark pantry-mark-on-dark",
          props.className,
        )}
      />
    </>
  );
}
