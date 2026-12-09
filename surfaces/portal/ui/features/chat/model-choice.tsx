import React from "react";
import { Check } from "lucide-react";
import { chatText } from "./chat-messages";
import { chooseChatEffort, type ChatEffort } from "@kiji-kinetics/control-api";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";
import type { ChatPageData } from "@kiji-kinetics/control-api/portal/chat";
import {
  effortDescription,
  effortLabel,
} from "@kiji-kinetics/ui/features/chat/effort-labels";

export function selectedModelFromData(data: ChatPageData): string | null {
  if (data.conversation !== null) return data.conversation.model;
  return data.model.kind === "ready" ? data.model.selected : null;
}

export function selectedModelFromState(
  selectedModel: string | null,
  data: ChatPageData,
): string | null {
  return selectedModel ?? selectedModelFromData(data);
}

export function selectedEffortFromData(data: ChatPageData): ChatEffort {
  if (data.conversation !== null)
    return selectedEffortFromConversation(data.conversation, data);
  if (data.model.kind !== "ready") return "medium";
  const option = data.model.options.find(
    modelOptionHasId.bind(null, data.model.selected),
  );
  return chooseChatEffort(null, option?.capabilities.effortOptions ?? []);
}

export function selectedEffortFromConversation(
  conversation: Chat,
  data: ChatPageData,
): ChatEffort {
  return selectedEffortFromModel(data, conversation.model, conversation.effort);
}

export function selectedEffortFromState(
  selectedEffort: ChatEffort | null,
  data: ChatPageData,
): ChatEffort {
  if (selectedEffort !== null) return selectedEffort;
  return selectedEffortFromData(data);
}

/** The chat's own tier as far as its model goes (`chooseChatEffort`). */
function selectedEffortFromModel(
  data: ChatPageData,
  model: string,
  stored: ChatEffort | null,
): ChatEffort {
  if (data.model.kind !== "ready") return stored ?? "medium";
  const option = data.model.options.find(modelOptionHasId.bind(null, model));
  return chooseChatEffort(stored, option?.capabilities.effortOptions ?? []);
}

export function renderEffortOption(
  selected: ChatEffort,
  choose: (
    effort: ChatEffort,
    event: React.MouseEvent<HTMLButtonElement>,
  ) => void,
  effort: ChatEffort,
  index: number,
): React.ReactNode {
  const selectedOption = selected === effort;
  return (
    <button
      key={effort}
      type="button"
      className="chat-model-option"
      data-selected={selectedOption ? "true" : "false"}
      aria-pressed={selectedOption}
      onClick={choose.bind(null, effort)}
    >
      <span>
        {effortLabel(effort)}
        <small>{effortDescription(effort, "chat")}</small>
      </span>
      {selectedOption ? <Check size={17} aria-hidden="true" /> : null}
      <span className="sr-only">{chatText().parts.option(index + 1)}</span>
    </button>
  );
}

export function modelName(
  data: ChatPageData,
  selectedModel: string | null,
): string | null {
  if (data.model.kind !== "ready" || selectedModel === null) return null;
  return (
    data.model.options.find(modelOptionHasId.bind(null, selectedModel))?.name ??
    null
  );
}

export function modelOptionHasId(
  id: string,
  option: { readonly id: string },
): boolean {
  return option.id === id;
}
