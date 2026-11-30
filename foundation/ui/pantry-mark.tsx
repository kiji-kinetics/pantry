import { joinClasses } from "./class-name";
import { PurinIcon, PurinMark } from "./purin-mark";
import "./pantry-mark.css";

/**
 * The Purin cat mark for Pantry and Sous Chef: the brand in the sidebar, on
 * the sign-in page and on the policy pages, and the avatar of the agent. The
 * cat is dark, so a light surface shows the bare mark and a dark surface
 * shows the mark on its cream tile. The Portal theme on the document element
 * picks one, so a theme change needs no render. `className` sizes both;
 * without one, the mark fills its box.
 */
export function PantryMark(props: {
  readonly className?: string;
}): React.ReactNode {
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
