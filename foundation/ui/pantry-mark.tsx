import { joinClasses } from "./class-name";
import { KijiMark } from "./kiji-mark";
import "./pantry-mark.css";

/**
 * The Kiji mark for Pantry and Sous Chef: the brand in the sidebar, on the
 * sign-in page and on the policy pages, and the avatar of the agent. It takes
 * the colour of the text, so one drawing serves both themes. `className`
 * sizes it; without one, the mark fills its box.
 */
export function PantryMark(props: {
  readonly className?: string;
}): React.ReactNode {
  return <KijiMark className={joinClasses("pantry-mark", props.className)} />;
}
