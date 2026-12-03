import React from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@kiji-kinetics/ui/index";
import { useNavigate } from "react-router";
import { useMessages } from "@kiji-kinetics/ui/language";
import { CUSTOM_CONNECTOR_MESSAGES } from "./custom-connector-messages";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";

export function ConnectorAuthoringAssistant(props: {
  readonly basePath: string;
}): React.ReactNode {
  const [request, setRequest] = React.useState("");
  const navigate = useNavigate();
  const messages = useMessages(CUSTOM_CONNECTOR_MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  return (
    <form
      className="connector-chat-start"
      onSubmit={continueInChat.bind(null, props.basePath, request, navigate)}
    >
      <label htmlFor="connector-request">{messages.whatToConnect}</label>
      <textarea
        id="connector-request"
        value={request}
        onChange={changeRequest.bind(null, setRequest)}
        rows={4}
        placeholder={messages.requestPlaceholder}
      />
      <p className="field-hint">{messages.requestHint}</p>
      <div className="connector-method-footer">
        <a href={props.basePath}>{shared.cancel}</a>
        <Button type="submit" variant="primary">
          {messages.continueInChat} <ArrowRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

function changeRequest(
  setRequest: React.Dispatch<React.SetStateAction<string>>,
  event: React.ChangeEvent<HTMLTextAreaElement>,
): void {
  setRequest(event.currentTarget.value);
}

function continueInChat(
  basePath: string,
  request: string,
  navigate: ReturnType<typeof useNavigate>,
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const path = basePath.replace(/\/integrations(?:\?.*)?$/u, "/chat");
  sessionStorage.setItem(`connector-chat-draft:${path}`, request.trim());
  void navigate(path);
}
