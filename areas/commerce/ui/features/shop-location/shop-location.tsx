import {
  SHOP_ADDRESS_MAX_CHARACTERS,
  type ShopLocation,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import {
  controlRefusalCode,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { codePointCount } from "@kiji-kinetics/std";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import {
  Button,
  ConfirmInPlace,
  SideDrawer,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import React from "react";
import { toast } from "sonner";

import "../shop-form.css";
import {
  draftOf,
  googleMapsUrl,
  locationOf,
  refusedField,
  splitPosition,
  type LocationDraft,
  type LocationProblem,
} from "./draft";
import { LOCATION_MESSAGES, type LocationText } from "./messages";
import {
  readShopLocation,
  saveShopLocation,
  type ShopLocationSetting,
} from "./requests";
import "./shop-location.css";

const SAVE = "save";
/** The count shows when the address comes near its limit. */
const COUNT_FROM = SHOP_ADDRESS_MAX_CHARACTERS - 40;

type LocationSave = Readonly<{
  expectedRevision: number;
  location: ShopLocation | null;
}>;

/**
 * The location of the shop on the Hours & roster page (Plan 170 phase 4):
 * where a buyer picks an order up. Each member reads it. An admin changes it
 * in a drawer, apart from the hours and the roster that the page saves
 * together. Commerce owns the rule.
 */
export function ShopLocationCard(
  props: Readonly<{ organisationId: string; canManage: boolean }>,
): React.ReactNode {
  const { organisationId, canManage } = props;
  const text = useMessages(LOCATION_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const headingId = React.useId();
  const { read, reload, retry } = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) => readShopLocation(organisationId, signal),
      [organisationId],
    ),
  );
  // A workspace with no shop has no location.
  if (read.kind === "loading") return null;
  if (read.kind === "ready" && read.value === null) return null;
  return (
    <section className="shop-location" aria-labelledby={headingId}>
      <h2 id={headingId}>{text.title}</h2>
      {read.kind === "failed" || read.value === null ? (
        <>
          <p role="alert">{text.readFailed}</p>
          <Button onClick={() => void retry()}>{common.tryAgain}</Button>
        </>
      ) : (
        <>
          <SavedLocation text={text} location={read.value.location} />
          {canManage ? (
            <LocationEditor
              organisationId={organisationId}
              text={text}
              saved={read.value}
              reload={reload}
            />
          ) : null}
          <p className="shop-location-small">{text.buyersSee}</p>
          {canManage ? null : (
            <p className="shop-location-small">{text.adminOnly}</p>
          )}
        </>
      )}
    </section>
  );
}

function SavedLocation(
  props: Readonly<{ text: LocationText; location: ShopLocation | null }>,
): React.ReactNode {
  const { text, location } = props;
  if (location === null)
    return <p className="shop-location-muted">{text.none}</p>;
  const { address, position } = location;
  return (
    <div className="shop-location-place">
      <p className="shop-location-address">{address}</p>
      {position === null ? null : (
        <p className="shop-location-muted">
          {text.pinAt(`${position.latitude}, ${position.longitude}`)}
        </p>
      )}
      <CheckOnMap text={text} location={location} />
    </div>
  );
}

/** A plain link: Google gets the address only when the person selects it. */
function CheckOnMap(
  props: Readonly<{ text: LocationText; location: ShopLocation }>,
): React.ReactNode {
  return (
    <a href={googleMapsUrl(props.location)} target="_blank" rel="noreferrer">
      {props.text.checkMap}
    </a>
  );
}

/** The button of the card, and the form that it opens. */
function LocationEditor(
  props: Readonly<{
    organisationId: string;
    text: LocationText;
    saved: ShopLocationSetting;
    reload: () => Promise<void>;
  }>,
): React.ReactNode {
  const { organisationId, text, saved } = props;
  const [open, setOpen] = React.useState(false);
  // The form keeps its text and the revision that it opened with, also after
  // a refused save: a second save cannot undo another person's change.
  const [draft, setDraft] = React.useState<LocationDraft>(() => draftOf(saved));
  const [problem, setProblem] = React.useState<LocationProblem | null>(null);
  const [pinOpen, setPinOpen] = React.useState(false);
  const save = useMutation<typeof SAVE, LocationSave, void>(
    (change, key) => saveShopLocation(organisationId, change, key),
    props.reload,
  );
  const state = save.state(SAVE);
  const error = state.kind === "failed" ? state.error : null;
  const changed = controlRefusalCode(error) === "shop_location_changed";
  const start = (from: ShopLocationSetting): void => {
    save.reset(SAVE);
    setProblem(null);
    setDraft(draftOf(from));
    setPinOpen((from.location?.position ?? null) !== null);
  };
  const refuse = (wrong: LocationProblem | null): void => {
    setProblem(wrong);
    if (wrong !== null && wrong.field !== "address") setPinOpen(true);
  };
  const send = async (change: LocationSave, done: string): Promise<void> => {
    const outcome = await save.run(SAVE, change);
    if (outcome.kind === "failed") refuse(refusedField(outcome.error));
    if (outcome.kind !== "done") return;
    setOpen(false);
    toast.success(done);
  };
  const submit = (from: LocationDraft): void => {
    const read = locationOf(from);
    refuse(read.ok ? null : read.problem);
    if (read.ok)
      void send(
        { expectedRevision: from.revision, location: read.location },
        text.saved,
      );
  };
  return (
    <>
      <Button
        onClick={() => {
          start(saved);
          setOpen(true);
        }}
      >
        {saved.location === null ? text.add : text.change}
      </Button>
      <LocationDrawer
        open={open}
        text={text}
        draft={draft}
        problem={problem}
        busy={save.busy}
        pinOpen={pinOpen}
        setPinOpen={setPinOpen}
        change={(part) => {
          setProblem(null);
          setDraft((current) => ({ ...current, ...part }));
        }}
        submit={() => submit(draft)}
        close={() => setOpen(false)}
        remove={
          saved.location === null
            ? null
            : () =>
                send(
                  { expectedRevision: draft.revision, location: null },
                  text.removed,
                )
        }
      >
        {changed && saved.revision !== draft.revision ? (
          <ChangedByAnother
            text={text}
            now={saved.location}
            busy={save.busy}
            keepMine={() => {
              const mine = { ...draft, revision: saved.revision };
              setDraft(mine);
              submit(mine);
            }}
            takeTheirs={() => start(saved)}
          />
        ) : error !== null &&
          problem === null &&
          refusedField(error) === null ? (
          <p className="error-text" role="alert">
            {changed
              ? text.failure.changed
              : (refusalMessage(error) ?? text.failure.other)}
          </p>
        ) : null}
      </LocationDrawer>
    </>
  );
}

/** The location that another person saved, beside the text of this person. */
function ChangedByAnother(
  props: Readonly<{
    text: LocationText;
    now: ShopLocation | null;
    busy: boolean;
    keepMine: () => void;
    takeTheirs: () => void;
  }>,
): React.ReactNode {
  const { text, now, busy } = props;
  return (
    <div className="shop-location-changed" role="alert">
      <p>{now === null ? text.changedToNone : text.changed}</p>
      {now === null ? null : (
        <div className="shop-location-place">
          <p className="shop-location-address">{now.address}</p>
          {now.position === null ? null : (
            <p>
              {text.pinAt(
                `${now.position.latitude}, ${now.position.longitude}`,
              )}
            </p>
          )}
        </div>
      )}
      <div className="shop-location-choices">
        <Button disabled={busy} onClick={props.keepMine}>
          {text.keepMine}
        </Button>
        <Button variant="link" disabled={busy} onClick={props.takeTheirs}>
          {text.takeTheirs}
        </Button>
      </div>
    </div>
  );
}

function LocationDrawer(
  props: Readonly<{
    open: boolean;
    text: LocationText;
    draft: LocationDraft;
    problem: LocationProblem | null;
    busy: boolean;
    /** The part with the position is open. */
    pinOpen: boolean;
    setPinOpen: (open: boolean) => void;
    change: (part: Partial<LocationDraft>) => void;
    submit: () => void;
    close: () => void;
    /** Null: the shop has no location to remove. */
    remove: (() => Promise<void>) | null;
    /** Why the save did not happen, when no field is wrong. */
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const { text, draft, problem, busy, change } = props;
  const formId = React.useId();
  const form = React.useRef<HTMLFormElement>(null);
  const checked = locationOf(draft);
  // The person goes to the refused field, also when its part was closed.
  React.useEffect(() => {
    if (problem === null) return;
    form.current
      ?.querySelector<HTMLElement>(`[name="${problem.field}"]`)
      ?.focus();
  }, [problem]);
  return (
    <SideDrawer
      open={props.open}
      title={text.title}
      close={props.close}
      footer={
        <Button variant="primary" type="submit" form={formId} disabled={busy}>
          {busy ? text.saving : text.save}
        </Button>
      }
    >
      <form
        ref={form}
        id={formId}
        className="side-drawer-body shop-form shop-location-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          props.submit();
        }}
      >
        <p className="shop-form-note">{text.buyersSee}</p>
        <AddressField
          text={text}
          value={draft.address}
          problem={problem}
          change={(address) => change({ address })}
        />
        <details
          className="shop-location-pin"
          open={props.pinOpen}
          onToggle={(event) => props.setPinOpen(event.currentTarget.open)}
        >
          <summary>{text.wrongPin}</summary>
          <p className="shop-form-note">{text.positionNote}</p>
          <div className="shop-location-position">
            {(["latitude", "longitude"] as const).map((name) => (
              <CoordinateField
                key={name}
                name={name}
                text={text}
                draft={draft}
                problem={problem}
                change={change}
              />
            ))}
          </div>
        </details>
        {checked.ok ? (
          <CheckOnMap text={text} location={checked.location} />
        ) : null}
        {props.children}
        {props.remove === null ? null : (
          <ConfirmInPlace
            label={text.remove}
            question={text.removeQuestion}
            consequence={text.removeConsequence}
            confirmLabel={text.removeConfirm}
            labelVariant="secondary"
            busy={busy}
            onConfirm={props.remove}
          />
        )}
      </form>
    </SideDrawer>
  );
}

function AddressField(
  props: Readonly<{
    text: LocationText;
    value: string;
    problem: LocationProblem | null;
    change: (address: string) => void;
  }>,
): React.ReactNode {
  const { text, value } = props;
  const fieldId = React.useId();
  const noteId = React.useId();
  const refused = fieldProblem(props.problem, "address", text);
  const characters = codePointCount(value.trim());
  return (
    <div className="shop-form-field">
      <label htmlFor={fieldId}>{text.address}</label>
      <textarea
        id={fieldId}
        name="address"
        rows={3}
        autoComplete="off"
        value={value}
        aria-invalid={refused !== null}
        aria-describedby={noteId}
        onChange={(event) => props.change(event.target.value)}
      />
      <span id={noteId} className="shop-location-place">
        {refused === null ? null : (
          <span className="error-text">{refused}</span>
        )}
        <small>
          {characters < COUNT_FROM ? text.addressNote : text.count(characters)}
        </small>
      </span>
    </div>
  );
}

/** Latitude or longitude. A pasted pair of numbers fills both fields. */
function CoordinateField(
  props: Readonly<{
    name: "latitude" | "longitude";
    text: LocationText;
    draft: LocationDraft;
    problem: LocationProblem | null;
    change: (part: Partial<LocationDraft>) => void;
  }>,
): React.ReactNode {
  const { name, text, draft, change } = props;
  const fieldId = React.useId();
  const errorId = React.useId();
  const refused = fieldProblem(props.problem, name, text);
  return (
    <div className="shop-form-field">
      <label htmlFor={fieldId}>{text[name]}</label>
      <input
        id={fieldId}
        name={name}
        type="text"
        // The number pad of a phone has no minus sign and no comma.
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        value={draft[name]}
        aria-invalid={refused !== null}
        aria-describedby={refused === null ? undefined : errorId}
        onPaste={(event) => {
          const pair = splitPosition(event.clipboardData.getData("text"));
          if (pair === null) return;
          event.preventDefault();
          change(pair);
        }}
        onBlur={() => {
          // A pair that a person typed, or that a phone pasted as typed text.
          const other = name === "latitude" ? "longitude" : "latitude";
          const pair = splitPosition(draft[name]);
          if (pair !== null && draft[other].trim() === "") change(pair);
        }}
        onChange={(event) => change({ [name]: event.target.value })}
      />
      {refused === null ? null : (
        <span id={errorId} className="error-text">
          {refused}
        </span>
      )}
    </div>
  );
}

/** What is wrong with one field, in words, or null when it is right. */
function fieldProblem(
  problem: LocationProblem | null,
  field: LocationProblem["field"],
  text: LocationText,
): string | null {
  if (problem?.field !== field) return null;
  switch (problem.reason) {
    case "empty":
      return text.problem.noAddress;
    case "too_long":
      return text.problem.tooLong;
    case "too_many_lines":
      return text.problem.tooManyLines;
    case "missing":
      return text.problem.missing;
    default:
      return text.problem[field];
  }
}
