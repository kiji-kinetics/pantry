import React from "react";
import type {
  CaseContextCollectionMetadataView,
  CaseContextCollectionRelationshipDecision,
  CaseContextCollectionRelationshipView,
} from "@kiji-kinetics/control-api";
import type { AccessControlOption, AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import { CaseSelect } from "./case-select";
import { accessMessages, type AccessMessages } from "./access-messages";

type Props = Readonly<{
  organisationId: string;
  cases: readonly AccessControlOption[];
  transport: AccessRouteTransport;
  canReview: boolean;
}>;
type State =
  | Readonly<{ kind: "idle"; caseRef: "" }>
  | Readonly<{ kind: "loading" | "saving"; caseRef: string }>
  | Readonly<{
      kind: "ready";
      caseRef: string;
      caseContextCollections: readonly CaseContextCollectionMetadataView[];
    }>
  | Readonly<{ kind: "failed"; caseRef: string; message: string }>;

export class RelatedCases extends React.Component<Props, State> {
  state: State = { kind: "idle", caseRef: "" };
  private requestVersion = 0;
  private selection = React.createRef<HTMLButtonElement>();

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
      caseHasReference.bind(null, caseRef),
    );
    if (selected === undefined || selected.revision === null) return;
    const version = ++this.requestVersion;
    this.setState({ kind: "loading", caseRef });
    try {
      const caseContextCollections =
        await this.props.transport.readCaseContextCollections(
          this.props.organisationId,
          caseRef,
          selected.revision,
        );
      if (version === this.requestVersion)
        this.setState(
          { kind: "ready", caseRef, caseContextCollections },
          this.focusSelection.bind(this),
        );
    } catch {
      if (version === this.requestVersion)
        this.setState({
          kind: "failed",
          caseRef,
          message: accessMessages().related.unavailable,
        });
    }
  }

  private refresh(): void {
    if (this.state.caseRef !== "") void this.load(this.state.caseRef);
  }

  private focusSelection(): void {
    this.selection.current?.focus();
  }

  private async review(
    caseContextCollection: CaseContextCollectionMetadataView,
    relationship: CaseContextCollectionRelationshipView,
    kind: CaseContextCollectionRelationshipDecision["kind"],
  ): Promise<void> {
    if (this.state.kind !== "ready" || !this.props.canReview) return;
    const caseRef = this.state.caseRef;
    const version = ++this.requestVersion;
    this.setState({ kind: "saving", caseRef });
    try {
      await this.props.transport.reviewCaseContextCollection(
        this.props.organisationId,
        caseContextCollection.caseContextCollectionId,
        caseContextCollection.revision,
        { kind, relationshipId: relationship.relationshipId },
      );
      if (version === this.requestVersion) await this.load(caseRef);
    } catch {
      if (version === this.requestVersion)
        this.setState({
          kind: "failed",
          caseRef,
          message: accessMessages().related.updateFailed,
        });
    }
  }

  private renderCaseContextCollection(
    words: Words,
    caseContextCollection: CaseContextCollectionMetadataView,
  ): React.ReactNode {
    return (
      <article key={caseContextCollection.caseContextCollectionId}>
        <h3>
          {caseContextCollection.issueKind.replaceAll("_", " ")} ·{" "}
          {caseContextCollection.issueInstance}
        </h3>
        <p>
          {words.anchor(
            words.lifecycle[caseContextCollection.lifecycle],
            caseContextCollection.anchorCaseId,
          )}
        </p>
        <ul>
          {caseContextCollection.relationships.map(
            this.renderRelationship.bind(this, words, caseContextCollection),
          )}
        </ul>
      </article>
    );
  }

  private renderRelationship(
    words: Words,
    caseContextCollection: CaseContextCollectionMetadataView,
    relationship: CaseContextCollectionRelationshipView,
  ): React.ReactNode {
    return (
      <li key={relationship.relationshipId}>
        <span>
          {relationship.caseId} · {words.kind[relationship.kind]}
        </span>{" "}
        {this.props.canReview &&
        caseContextCollection.lifecycle === "open" &&
        relationship.kind === "suggested" ? (
          <>
            <button
              type="button"
              onClick={this.review.bind(
                this,
                caseContextCollection,
                relationship,
                "confirm",
              )}
            >
              {words.confirm}
            </button>{" "}
            <button
              type="button"
              onClick={this.review.bind(
                this,
                caseContextCollection,
                relationship,
                "reject",
              )}
            >
              {words.reject}
            </button>
          </>
        ) : null}
        {this.props.canReview &&
        caseContextCollection.lifecycle === "open" &&
        relationship.kind === "attached" ? (
          <button
            type="button"
            onClick={this.review.bind(
              this,
              caseContextCollection,
              relationship,
              "detach",
            )}
          >
            {words.detach}
          </button>
        ) : null}
      </li>
    );
  }

  render(): React.ReactNode {
    const state = this.state;
    // The page around it re-renders on a change of language.
    const words = accessMessages().related;
    const busy = state.kind === "loading" || state.kind === "saving";
    return (
      <section
        className="portal-band access35-related-cases"
        aria-labelledby="related-cases-title"
      >
        <h2 id="related-cases-title">{words.title}</h2>
        <p>{words.intro}</p>
        <div className="access35-related-controls">
          <CaseSelect
            id="related-cases-selection"
            cases={this.props.cases}
            value={state.caseRef}
            onChange={this.select.bind(this)}
            disabled={busy}
            triggerRef={this.selection}
          />
          <button
            type="button"
            aria-label={words.reloadLabel}
            onClick={this.refresh.bind(this)}
            disabled={busy || state.caseRef === ""}
          >
            {words.reload}
          </button>
        </div>
        <p role="status">{relatedCasesStatus(words, state)}</p>
        {state.kind === "failed" ? <p role="alert">{state.message}</p> : null}
        {state.kind === "ready"
          ? state.caseContextCollections.map(
              this.renderCaseContextCollection.bind(this, words),
            )
          : null}
      </section>
    );
  }
}

type Words = AccessMessages["related"];

function relatedCasesStatus(words: Words, state: State): string {
  if (state.kind === "loading") return words.reading;
  if (state.kind === "saving") return words.updating;
  if (state.kind === "ready" && state.caseContextCollections.length === 0)
    return words.none;
  return "";
}

function caseHasReference(
  reference: string,
  option: AccessControlOption,
): boolean {
  return option.refId === reference;
}
