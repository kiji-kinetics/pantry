import { joinClasses } from "./class-name";
import { KijiMark } from "./kiji-mark";
import "./pantry-mark.css";

export function PantryMark(props: {
  readonly className?: string;
}): React.ReactNode {
  return <KijiMark className={joinClasses("pantry-mark", props.className)} />;
}
