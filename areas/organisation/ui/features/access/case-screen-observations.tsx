import React from "react";
import type { CaseScreenObservationView } from "@kiji-kinetics/control-api";
import type {
  AccessControlOption,
  AccessRouteTransport,
} from "@kiji-kinetics/control-api/portal/access-models";
import { workspaceAreaLabel } from "@kiji-kinetics/ui/page-names";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { accessMessages, type AccessMessages } from "./access-messages";
import { CaseSelect } from "./case-select";
import "./case-screen-observations.css";

/**
 * Knowledge › Context › On screen (Plan 87 phase 5): the pages that the
 * agent of one Case received from a person's screen, with the time and the
 * records on screen. It shows no value from a page, and only the chats that
 * the reader may see.
 */
type Props = Readonly<{
  organisationId: string;
  cases: readonly AccessControlOption[];
  transport: AccessRouteTransport;
}>;

type State =
  | Readonly<{ kind: "idle"; caseRef: "" }>
  | Readonly<{ kind: "loading"; caseRef: string }>
  | Readonly<{
      kind: "ready";
      caseRef: string;
      observations: readonly CaseScreenObservationView[];
    }>
  | Readonly<{ kind: "failed"; caseRef: string; message: string }>;

export class CaseScreenObservations extends React.Component<Props, State> {
  state: State = { kind: "idle", caseRef: "" };
  private requestVersion = 0;

  componentWillUnmount(): void {
    this.requestVersion += 1;
  }

  private select(value: string | null): void {
    const caseRef = value ?? "";
    if (caseRef === "") {
      this.requestVersion += 1;
      this.setState({ kind: "idle", caseRef: "" });
    } else void this.load(caseRef);
  }

  private async load(caseRef: string): Promise<void> {
    const selected = this.props.cases.find(
      (option) => option.refId === caseRef,
    );
    if (selected === undefined || selected.revision === null) return;
    const version = ++this.requestVersion;
    this.setState({ kind: "loading", caseRef });
    try {
      const observations =
        await this.props.transport.readCaseScreenObservations(
          this.props.organisationId,
          caseRef,
          selected.revision,
        );
      if (version === this.requestVersion)
        this.setState({ kind: "ready", caseRef, observations });
    } catch {
      if (version === this.requestVersion)
        this.setState({
          kind: "failed",
          caseRef,
          message: accessMessages().onScreen.unavailable,
        });
    }
  }

  render(): React.ReactNode {
    const state = this.state;
    // The page around it re-renders on a change of language.
    const messages = accessMessages().onScreen;
    return (
      <section
        className="portal-band access35-related-cases"
        id="on-screen"
        aria-labelledby="on-screen-title"
      >
        <h2 id="on-screen-title">{messages.title}</h2>
        <p>{messages.intro}</p>
        <div className="access35-related-controls">
          <CaseSelect
            id="on-screen-selection"
            cases={this.props.cases}
            value={state.caseRef}
            onChange={this.select.bind(this)}
            disabled={state.kind === "loading"}
          />
        </div>
        {renderState(messages, state)}
      </section>
    );
  }
}

function renderState(
  messages: AccessMessages["onScreen"],
  state: State,
): React.ReactNode {
  switch (state.kind) {
    case "idle":
      return null;
    case "loading":
      return <p role="status">{messages.loading}</p>;
    case "failed":
      return <p role="alert">{state.message}</p>;
    case "ready":
      return state.observations.length === 0 ? (
        <p>{messages.none}</p>
      ) : (
        <ul className="access-on-screen-list" aria-label={messages.list}>
          {state.observations.map(renderObservation.bind(null, messages))}
        </ul>
      );
  }
}

function renderObservation(
  messages: AccessMessages["onScreen"],
  observation: CaseScreenObservationView,
  index: number,
): React.ReactNode {
  const page =
    observation.record === null
      ? observation.page
      : `${observation.page} › ${observation.record}`;
  return (
    <li key={`${observation.sentAt}:${index}`}>
      <span className="access-on-screen-page">{page}</span>
      <span className="access-on-screen-meta">
        {workspaceAreaLabel(observation.area, portalLanguage())} ·{" "}
        {messages.onScreen} ·{" "}
        <time dateTime={new Date(observation.capturedAt).toISOString()}>
          {new Date(observation.capturedAt).toLocaleString(portalLocale())}
        </time>
      </span>
      <span className="access-on-screen-sources">
        {observation.sources.length === 0
          ? messages.noRecords
          : observation.sources
              .map(
                (source) =>
                  `${source.kind} ${source.id}${source.revision === null ? messages.unsaved : messages.revision(source.revision)}`,
              )
              .join("; ")}
      </span>
    </li>
  );
}
