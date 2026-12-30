type DecisionCardConfirm = Readonly<{
  title: string;
  text: string;
  confirm: string;
  deny: string;
}>;

export type DecisionCardButton =
  | Readonly<{
      kind: "link";
      actionId: string;
      label: string;
      url: string;
      primary: boolean;
    }>
  | Readonly<{
      kind: "answer";
      actionId: string;
      label: string;
      value: string;
      primary: boolean;
      confirm: DecisionCardConfirm | null;
    }>;

export function decisionCardBlocks(
  text: string,
  buttons: readonly DecisionCardButton[],
): readonly Record<string, unknown>[] {
  return [
    { type: "section", text: { type: "mrkdwn", text } },
    ...(buttons.length === 0
      ? []
      : [{ type: "actions", elements: buttons.map(buttonElement) }]),
  ];
}

function buttonElement(button: DecisionCardButton): Record<string, unknown> {
  const label = { type: "plain_text", text: button.label };
  if (button.kind === "link")
    return {
      type: "button",
      action_id: button.actionId,
      ...(button.primary ? { style: "primary" } : {}),
      text: label,
      url: button.url,
    };
  return {
    type: "button",
    action_id: button.actionId,
    text: label,
    ...(button.primary ? { style: "primary" } : {}),
    value: button.value,
    ...(button.confirm === null
      ? {}
      : {
          confirm: {
            title: { type: "plain_text", text: button.confirm.title },
            text: { type: "plain_text", text: button.confirm.text },
            confirm: { type: "plain_text", text: button.confirm.confirm },
            deny: { type: "plain_text", text: button.confirm.deny },
          },
        }),
  };
}

export function slackLine(text: string): string {
  return text
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}
