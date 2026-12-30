import { decisionCardBlocks } from "./decision-card";

export function noticeCardBlocks(
  text: string,
  button: Readonly<{ actionId: string; label: string; url: string }> | null,
): readonly Record<string, unknown>[] {
  return decisionCardBlocks(
    text,
    button === null ? [] : [{ kind: "link", primary: true, ...button }],
  );
}
