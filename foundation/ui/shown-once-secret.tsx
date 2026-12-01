import React from "react";
import { Copy } from "lucide-react";
import { Button } from "./button";
import "./shown-once-secret.css";

type ShownOnceSecretProps = Readonly<{
  /** The secret, or null when it was shown before. */
  secret: string | null;
  /** What the secret is, for example "API key". */
  label: string;
  /** What to do now, for example "Copy this key now. …". */
  note: string;
  /** What to do when the secret can no longer be shown. */
  gone: string;
  /** Drops the secret: the person leaves the page with it on screen. */
  onLeave: () => void;
}>;

/**
 * A secret that Pantry shows one time, with a copy button. The caller keeps
 * the secret only in the state that renders this, so closing the drawer takes
 * it out of the page. It also leaves with the page, so that a page that the
 * browser restores from its memory shows no secret.
 */
export function ShownOnceSecret(props: ShownOnceSecretProps): React.ReactNode {
  const { secret, onLeave } = props;
  const [copy, setCopy] = React.useState<"idle" | "copied" | "failed">("idle");
  const leave = React.useRef(onLeave);
  leave.current = onLeave;
  React.useEffect(() => {
    const drop = (): void => leave.current();
    window.addEventListener("pagehide", drop);
    return () => window.removeEventListener("pagehide", drop);
  }, []);
  if (secret === null)
    return <p className="pantry-shown-once-note">{props.gone}</p>;
  return (
    <>
      <p className="pantry-shown-once-note">{props.note}</p>
      <div className="pantry-shown-once">
        <code aria-label={props.label}>{secret}</code>
        <Button
          variant="secondary"
          autoFocus
          onClick={() => void copyText(secret).then(setCopy)}
        >
          <Copy size={16} aria-hidden="true" />
          {copy === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      {copy === "failed" ? (
        <p className="pantry-shown-once-failed" role="alert">
          Copy failed. Select the text and copy it.
        </p>
      ) : null}
    </>
  );
}

async function copyText(text: string): Promise<"copied" | "failed"> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
