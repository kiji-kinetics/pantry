import * as Y from "yjs";
import {
  createSyncProtocol,
  type SyncBaseExtension,
  type SyncDocumentRevision,
  type SyncProtocolSpec,
  type SyncServerExtension,
} from "./sync-protocol.ts";
import {
  YJS_ENCODING_FAILURE_CODES,
  parseYjsEncoding,
  type ParsedYjsEncoding,
  type YjsEncodingFailure,
  type YjsEncodingKind,
  type YjsEncodingLimits,
} from "./yjs-encoding.ts";

type EncodingCode = YjsEncodingFailure["code"];

export type SharedDocResult<T, Code extends string> =
  | { readonly ok: true; readonly value: T; readonly error?: never }
  | {
      readonly ok: false;
      readonly error: { readonly code: Code };
      readonly value?: never;
    };

export type SharedDocError<Own extends string> = Readonly<{
  code: EncodingCode | Own;
}>;

export function sharedDocSuccess<T>(value: T): SharedDocResult<T, never> {
  return { ok: true, value };
}

export function sharedDocFailure<Code extends string>(
  code: Code,
): SharedDocResult<never, Code> {
  return { ok: false, error: { code } };
}

class Encoding<K extends YjsEncodingKind, Schema extends string> {
  readonly #encoding: ParsedYjsEncoding<K>;
  readonly kind: K;
  declare readonly schema?: Schema;

  constructor(encoding: ParsedYjsEncoding<K>) {
    this.#encoding = encoding;
    this.kind = encoding.kind;
  }

  encode(): Uint8Array {
    return this.#encoding.encode();
  }
}

export type SharedDocEncoding<
  K extends YjsEncodingKind,
  Schema extends string,
> = Encoding<K, Schema>;

type SharedEncodingSpec<Schema extends string, Own extends string> = Readonly<{
  schema: Schema;
  limits: YjsEncodingLimits;
  failures: readonly Own[];
  validateEncoded?: (bytes: Uint8Array) => NoInfer<Own> | null;
}>;

type SharedSyncProtocolSpec<
  Selection,
  Schema extends string,
  Code extends string,
  Room extends string,
  Extension extends SyncServerExtension,
> = Omit<
  SyncProtocolSpec<
    Selection,
    Encoding<"state_vector", Schema>,
    Encoding<"update", Schema>,
    Code | Room,
    Extension
  >,
  "parseStateVector" | "parseUpdate" | "documentFailureCodes"
> &
  Readonly<{
    roomFailureCodes?: readonly Room[];
  }>;

export function defineSharedEncoding<
  const Schema extends string,
  const Own extends string,
>(spec: SharedEncodingSpec<Schema, Own>) {
  type Code = EncodingCode | Own;
  type Result<T> = SharedDocResult<T, Code>;
  const failureCodes: readonly Code[] = [
    ...YJS_ENCODING_FAILURE_CODES,
    ...spec.failures,
  ];

  function parse<K extends YjsEncodingKind>(
    kind: K,
    bytes: Uint8Array,
  ): Result<Encoding<K, Schema>> {
    const parsed = parseYjsEncoding(kind, bytes, spec.limits);
    if (!parsed.ok) return parsed;
    if (kind !== "state_vector" && spec.validateEncoded !== undefined) {
      const refused = spec.validateEncoded(parsed.value.encode());
      if (refused !== null) return sharedDocFailure(refused);
    }
    return sharedDocSuccess(new Encoding<K, Schema>(parsed.value));
  }

  function parseState(bytes: Uint8Array): Result<Encoding<"state", Schema>> {
    return parse("state", bytes);
  }

  function parseUpdate(bytes: Uint8Array): Result<Encoding<"update", Schema>> {
    return parse("update", bytes);
  }

  function parseStateVector(
    bytes: Uint8Array,
  ): Result<Encoding<"state_vector", Schema>> {
    return parse("state_vector", bytes);
  }

  function syncProtocol<
    Selection,
    Metadata extends Readonly<Record<string, unknown>> = SyncDocumentRevision,
    Room extends string = never,
    Extension extends SyncServerExtension = SyncBaseExtension,
  >(
    protocol: SharedSyncProtocolSpec<Selection, Schema, Code, Room, Extension>,
  ) {
    const { roomFailureCodes = [], ...rest } = protocol;
    return createSyncProtocol<
      Selection,
      Encoding<"state_vector", Schema>,
      Encoding<"update", Schema>,
      Code | Room,
      Metadata,
      Extension
    >({
      ...rest,
      parseStateVector,
      parseUpdate,
      documentFailureCodes: [...failureCodes, ...roomFailureCodes],
    });
  }

  return {
    schema: spec.schema,
    limits: spec.limits,
    encoding: { parse },
    parseState,
    parseUpdate,
    parseStateVector,
    syncProtocol,
  };
}

const UNDONE_EDIT = Symbol("undone edit");

type SharedDocRoots = Readonly<Record<string, "map" | "text">>;

type SharedDocSpec<
  Schema extends string,
  Own extends string,
> = SharedEncodingSpec<Schema, Own> &
  Readonly<{
    roots: SharedDocRoots;
    shapeFailure: NoInfer<Own>;
    validate: (
      doc: Y.Doc,
    ) => SharedDocResult<null, EncodingCode | NoInfer<Own>>;
    unchangedFailure?: NoInfer<Own>;
  }>;

export function defineSharedDoc<
  const Schema extends string,
  const Own extends string,
>(spec: SharedDocSpec<Schema, Own>) {
  type Code = EncodingCode | Own;
  type Result<T> = SharedDocResult<T, Code>;
  type State = Encoding<"state", Schema>;
  type Update = Encoding<"update", Schema>;
  type StateVector = Encoding<"state_vector", Schema>;

  const encoding = defineSharedEncoding<Schema, Own>(spec);
  const { parseState, parseUpdate, parseStateVector } = encoding;
  const roots = Object.entries(spec.roots);

  function emptyDocument(options?: Readonly<{ gc: boolean }>): Y.Doc {
    const doc = new Y.Doc(options);
    for (const [name, type] of roots) {
      if (type === "map") doc.getMap(name);
      else doc.getText(name);
    }
    return doc;
  }

  function undoUpdate(
    before: State,
    edit: Update,
    today: Y.Doc,
  ): Uint8Array | null {
    const replay = emptyDocument({ gc: false });
    const manager = new Y.UndoManager(
      roots.map(([name, type]) =>
        type === "map" ? replay.getMap(name) : replay.getText(name),
      ),
      { trackedOrigins: new Set([UNDONE_EDIT]), captureTimeout: 0 },
    );
    const updates: Uint8Array[] = [];
    const capture = (update: Uint8Array): void => {
      updates.push(update);
    };
    try {
      Y.applyUpdate(replay, before.encode());
      Y.applyUpdate(replay, edit.encode(), UNDONE_EDIT);
      manager.stopCapturing();
      Y.applyUpdate(replay, Y.encodeStateAsUpdate(today));
      replay.on("update", capture);
      manager.undo();
      return updates.length === 0 ? null : Y.mergeUpdates(updates);
    } finally {
      replay.off("update", capture);
      manager.destroy();
      replay.destroy();
    }
  }

  function copyDocument(source: Y.Doc): Y.Doc {
    const candidate = emptyDocument();
    Y.applyUpdate(candidate, Y.encodeStateAsUpdate(source));
    candidate.clientID = source.clientID;
    return candidate;
  }

  function validate(doc: Y.Doc): Result<null> {
    if (doc.share.size !== roots.length)
      return sharedDocFailure(spec.shapeFailure);
    for (const [name, type] of roots) {
      const root = doc.share.get(name);
      if (!(type === "map" ? root instanceof Y.Map : root instanceof Y.Text))
        return sharedDocFailure(spec.shapeFailure);
    }
    return spec.validate(doc);
  }

  function restore(state: State): Result<Y.Doc> {
    const doc = emptyDocument();
    try {
      Y.applyUpdate(doc, state.encode());
      const valid = validate(doc);
      if (!valid.ok) {
        doc.destroy();
        return valid;
      }
      return sharedDocSuccess(doc);
    } catch {
      doc.destroy();
      return sharedDocFailure("invalid_state");
    }
  }

  abstract class Doc {
    #doc: Y.Doc;

    protected constructor(doc: Y.Doc) {
      this.#doc = doc;
    }

    protected get doc(): Y.Doc {
      return this.#doc;
    }

    state(): Result<State> {
      return parseState(Y.encodeStateAsUpdate(this.#doc));
    }

    stateVector(): Result<StateVector> {
      return parseStateVector(Y.encodeStateVector(this.#doc));
    }

    syncUpdate(remoteStateVector: StateVector): Result<Update> {
      try {
        return parseUpdate(
          Y.encodeStateAsUpdate(this.#doc, remoteStateVector.encode()),
        );
      } catch {
        return sharedDocFailure("invalid_state_vector");
      }
    }

    apply(update: Update): Result<null> {
      const candidate = copyDocument(this.#doc);
      try {
        Y.applyUpdate(candidate, update.encode());
        const valid = validate(candidate);
        if (!valid.ok) {
          candidate.destroy();
          return valid;
        }
      } catch {
        candidate.destroy();
        return sharedDocFailure("invalid_update");
      }
      this.#replace(candidate);
      return sharedDocSuccess(null);
    }

    undo(before: State, edit: Update): Result<Update | null> {
      let inverse: Uint8Array | null;
      try {
        inverse = undoUpdate(before, edit, this.#doc);
      } catch {
        return sharedDocFailure("invalid_update");
      }
      if (inverse === null) return sharedDocSuccess(null);
      const update = parseUpdate(inverse);
      if (!update.ok) return update;
      const applied = this.apply(update.value);
      return applied.ok ? update : applied;
    }

    destroy(): void {
      this.#doc.destroy();
    }

    protected mutate(operation: (doc: Y.Doc) => Result<null>): Result<Update> {
      const { candidate, updates, changed } = this.#run(operation);
      if (!changed.ok) {
        candidate.destroy();
        return changed;
      }
      const valid = validate(candidate);
      if (!valid.ok) {
        candidate.destroy();
        return valid;
      }
      if (updates.length === 0) {
        candidate.destroy();
        if (spec.unchangedFailure === undefined)
          throw new Error(`${spec.schema} defines no unchangedFailure`);
        return sharedDocFailure(spec.unchangedFailure);
      }
      return this.#accept(candidate, updates);
    }

    protected mutateIfChanged(
      operation: (doc: Y.Doc) => Result<boolean>,
    ): Result<Update | null> {
      const { candidate, updates, changed } = this.#run(operation);
      if (!changed.ok) {
        candidate.destroy();
        return changed;
      }
      if (!changed.value || updates.length === 0) {
        candidate.destroy();
        return sharedDocSuccess(null);
      }
      const valid = validate(candidate);
      if (!valid.ok) {
        candidate.destroy();
        return valid;
      }
      return this.#accept(candidate, updates);
    }

    protected stage(change: (candidate: Y.Doc) => void): Result<Update> {
      const candidate = copyDocument(this.#doc);
      let update: Update;
      try {
        change(candidate);
        const valid = validate(candidate);
        if (!valid.ok) {
          candidate.destroy();
          return valid;
        }
        const encoded = parseUpdate(
          Y.encodeStateAsUpdate(candidate, Y.encodeStateVector(this.#doc)),
        );
        if (!encoded.ok) {
          candidate.destroy();
          return encoded;
        }
        update = encoded.value;
      } catch {
        candidate.destroy();
        return sharedDocFailure("invalid_update");
      }
      this.#replace(candidate);
      return sharedDocSuccess(update);
    }

    #run<T>(operation: (doc: Y.Doc) => Result<T>) {
      const candidate = copyDocument(this.#doc);
      const updates: Uint8Array[] = [];
      const capture = (update: Uint8Array): void => {
        updates.push(update);
      };
      candidate.on("update", capture);
      try {
        return { candidate, updates, changed: operation(candidate) };
      } finally {
        candidate.off("update", capture);
      }
    }

    #accept(candidate: Y.Doc, updates: Uint8Array[]): Result<Update> {
      const update = parseUpdate(Y.mergeUpdates(updates));
      if (!update.ok) {
        candidate.destroy();
        return update;
      }
      this.#replace(candidate);
      return update;
    }

    #replace(candidate: Y.Doc): void {
      this.#doc.destroy();
      this.#doc = candidate;
    }
  }

  return { ...encoding, emptyDocument, restore, Doc };
}

export function checkDocumentSize(
  doc: Y.Doc,
  limits: YjsEncodingLimits,
): SharedDocResult<null, "state_too_large" | "state_vector_too_large"> {
  if (Y.encodeStateAsUpdate(doc).byteLength > limits.state)
    return sharedDocFailure("state_too_large");
  if (Y.encodeStateVector(doc).byteLength > limits.stateVector)
    return sharedDocFailure("state_vector_too_large");
  return sharedDocSuccess(null);
}
