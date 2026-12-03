import { ArrowUp, Sparkles } from "lucide-react";
import React from "react";
import { useMessages } from "@kiji-kinetics/ui/language";
import { askAgentInChat } from "./recipe-workspace";
import { GRAPH_MESSAGES } from "./recipe-graph-messages";

const COMPOSER_EXAMPLE_MS = 6000;

/** The words go to the chat as a draft. A person reads them there and sends them. */
export function AgentComposer(
  props: Readonly<{ chatPath: string; workflowId: string }>,
): React.ReactNode {
  const messages = useMessages(GRAPH_MESSAGES).composer;
  const examples = messages.examples.length;
  const [words, setWords] = React.useState("");
  const [example, setExample] = React.useState(0);
  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setExample((value) => (value + 1) % examples);
    }, COMPOSER_EXAMPLE_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [examples]);
  const asked = words.trim();
  function submit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (asked === "") return;
    askAgentInChat(props.chatPath, messages.words(props.workflowId, asked));
  }
  return (
    <form
      className="recipe-graph-float recipe-graph-composer"
      onSubmit={submit}
    >
      <Sparkles size={16} aria-hidden="true" />
      <input
        aria-label={messages.tell}
        placeholder={messages.examples[example]}
        value={words}
        onChange={(event) => {
          setWords(event.currentTarget.value);
        }}
      />
      <button type="submit" aria-label={messages.send} disabled={asked === ""}>
        <ArrowUp size={16} aria-hidden="true" />
      </button>
    </form>
  );
}
