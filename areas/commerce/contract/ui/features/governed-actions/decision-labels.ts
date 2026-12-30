import type {
  DecisionButton,
  DecisionRefusalConfirm,
} from "@kiji-kinetics/ui/index";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

const MESSAGES = defineMessages({
  en: {
    allow: { approve: "Approve and apply", apply: "Apply change" },
    reject: "Reject",
    rejectChange: "Reject change",
    keepProposal: "Keep proposal",
    confirmRejection: "Confirm the rejection",
  },
  ja: {
    allow: { approve: "承認して適用", apply: "変更を適用" },
    reject: "却下",
    rejectChange: "変更を却下",
    keepProposal: "提案を残す",
    confirmRejection: "却下の確認",
  },
});

export function governedActionAllow(
  language: Language,
): (typeof MESSAGES)["en"]["allow"] {
  return MESSAGES[language].allow;
}

export function governedActionRefusal(input: {
  readonly onSelect: () => void | Promise<void>;
  readonly className?: string;
  readonly language: Language;
}): DecisionButton & Readonly<{ confirm: DecisionRefusalConfirm }> {
  const messages = MESSAGES[input.language];
  return {
    label: messages.reject,
    ...(input.className === undefined ? {} : { className: input.className }),
    onSelect: input.onSelect,
    confirm: {
      label: messages.rejectChange,
      className: "danger-button",
      keepLabel: messages.keepProposal,
      ...(input.className === undefined
        ? {}
        : { keepClassName: input.className }),
      groupLabel: messages.confirmRejection,
      resetWhenDone: true,
    },
  };
}
