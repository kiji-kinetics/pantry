import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import { machineTransition } from "@kiji-kinetics/std/state-machine";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant } from "@kiji-kinetics/type-utils";
import type {
  BakeKitchenPorts,
  HandBakeCommand,
  HandBakeOutcome,
} from "./commands";
import { HAND_BAKE_MACHINE } from "./hand-bake.machine";
import {
  insertHandRecord,
  isUnsettled,
  readBlockingHandRecord,
  readHandRecord,
  writeHandEnd,
  writeHandIntent,
  type BakeHandRecord,
  type UnsettledHandState,
} from "./hand-records";
import { readBakeStockLevel, readProductProposals } from "./records";
import {
  MAX_BAKE_PIECES,
  mayDecideBakes,
  refuseBake as refuse,
  type BakeCommandError,
  type BakePerson,
} from "./rules";

/**
 * The bakes that a person makes by hand (Plan 24). A record writes its intent
 * first, then changes the counter stock once under the key of its revision,
 * and then settles. When the answer of Commerce is lost, the record stays
 * unsettled, and the same request finishes it: the key makes it one change.
 */

type HandBakeResult = Result<HandBakeOutcome, BakeCommandError>;

// Each refusal of a hand bake has its Japanese in `BAKE_TEXTS` (Plan 101).
const bakeText = BAKE_TEXTS.text;

/** The stock change of one intent has one key. */
function stockKey(record: BakeHandRecord): string {
  return `bake_${record.recordId}_${record.revision}`;
}

function piecesValid(pieces: number, least: number): boolean {
  return (
    Number.isInteger(pieces) && pieces >= least && pieces <= MAX_BAKE_PIECES
  );
}

function refuseRole(): Result<never, BakeCommandError> {
  return refuse(
    "bake_role_insufficient",
    bakeText(
      "Only an operator, an admin or the owner may record, correct or undo a bake.",
    ),
  );
}

/** How an intent ends, when Commerce made the change and when it refused. */
const ENDS = {
  recording: { made: "settle_record", refused: "refuse_record" },
  correcting: { made: "settle_correction", refused: "withdraw_correction" },
  undoing: { made: "settle_undo", refused: "withdraw_undo" },
} as const satisfies Record<UnsettledHandState, object>;

/**
 * Finishes the intent of an unsettled record. It runs for the request that
 * wrote the intent, and again for the same request after a lost answer.
 */
async function finishIntent(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  record: BakeHandRecord,
  ports: BakeKitchenPorts,
  now: number,
): Promise<HandBakeResult> {
  if (!isUnsettled(record.state))
    throw new Error("A settled hand bake has no intent to finish.");
  const ends = ENDS[record.state];
  const pieces = record.targetPieces - record.goodPieces;
  const changed =
    pieces === 0
      ? { ok: true as const, value: { receiptId: null } }
      : await ports.changeCounterStock({
          product: record,
          pieces,
          key: stockKey(record),
          reason: reasonOf(record),
          changedBy: record.changedBy,
        });
  // Nobody knows if the stock changed: the record keeps its intent.
  if (!changed.ok && changed.error.code !== "bake_stock_refused")
    return changed;
  const move = changed.ok
    ? machineTransition(HAND_BAKE_MACHINE, record.state, ends.made)
    : machineTransition(HAND_BAKE_MACHINE, record.state, ends.refused);
  if (!move.allowed) throw new Error("A hand bake intent has no end.");
  await writeHandEnd(
    db,
    organisationId,
    record,
    changed.ok
      ? {
          state: move.to === "undone" ? "undone" : "recorded",
          receiptId: changed.value.receiptId,
        }
      : { state: move.to === "refused" ? "refused" : "withdrawn" },
    now,
  );
  if (!changed.ok)
    return refuse(
      "bake_stock_refused",
      record.state === "recording"
        ? bakeText("{message} The bake was not recorded.", {
            message: changed.error.message,
          })
        : bakeText("{message} The bake keeps its count of {pieces}.", {
            message: changed.error.message,
            pieces: record.goodPieces,
          }),
    );
  return outcomeOf(db, organisationId, record.recordId, true);
}

function reasonOf(record: BakeHandRecord): string {
  const bake = `Hand bake ${record.recordId}`;
  switch (record.state) {
    case "correcting":
      return `${bake}: a person corrected the good pieces of ${record.productName} from ${record.goodPieces} to ${record.targetPieces}.`;
    case "undoing":
      return `${bake}: a person undid the bake of ${record.goodPieces} ${record.productName}.`;
    default:
      return `${bake}: ${record.targetPieces} good pieces of ${record.productName} reached the counter.`;
  }
}

async function outcomeOf(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  recordId: string,
  changed: boolean,
): Promise<HandBakeResult> {
  const record = await readHandRecord(db, organisationId, recordId);
  if (record === null) throw new Error("A written hand bake is missing.");
  return { ok: true, value: { kind: "hand_bake", record, changed } };
}

/**
 * Records one bake. The caller makes the record id, so the same request again
 * finishes or repeats the same bake, and never makes a second one.
 */
export async function recordHandBake(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  command: Variant<HandBakeCommand, "hand_record">,
  ports: BakeKitchenPorts,
  now: number,
): Promise<HandBakeResult> {
  const { person } = command;
  if (!mayDecideBakes(person.role)) return refuseRole();
  if (
    !piecesValid(command.plannedPieces, 1) ||
    !piecesValid(command.goodPieces, 0)
  )
    return refuse(
      "bake_quantity_invalid",
      bakeText(
        "Give a whole number of planned pieces from 1 to {max}, and of good pieces from 0.",
        { max: MAX_BAKE_PIECES },
      ),
    );
  const known = await readHandRecord(db, organisationId, command.recordId);
  if (known !== null)
    return repeatRecord(db, organisationId, command, known, ports, now);
  const level = await readBakeStockLevel(
    db,
    organisationId,
    command.inventoryItemId,
    now,
  );
  if (
    level === null ||
    (command.productName !== null && command.productName !== level.productName)
  )
    return refuse(
      "bake_level_missing",
      command.productName === null
        ? bakeText(
            "This product has no stock level. An admin sets one on the Bakes page.",
          )
        : bakeText(
            "{product} has no stock level. An admin sets one on the Bakes page.",
            { product: command.productName },
          ),
    );
  const { active } = await readProductProposals(
    db,
    organisationId,
    level.inventoryItemId,
  );
  if (active !== null)
    return refuse(
      "bake_proposal_active",
      bakeText("{product} has a bake proposal. Decide the proposal first.", {
        product: level.productName,
      }),
    );
  const stock = await ports.counterStock(level.inventoryItemId);
  if (stock === null)
    return refuse(
      "bake_stock_refused",
      bakeText(
        "The counter stock of {product} is not counted. Count it on the Products page first.",
        { product: level.productName },
      ),
    );
  const inserted = await insertHandRecord(db, organisationId, {
    recordId: command.recordId,
    inventoryItemId: level.inventoryItemId,
    productName: level.productName,
    stockLocationId: stock.locationId,
    plannedPieces: command.plannedPieces,
    targetPieces: command.goodPieces,
    by: person.userId,
    role: person.role,
    at: now,
  });
  const record = await readHandRecord(db, organisationId, command.recordId);
  if (record === null)
    return refuseBlocked(
      await readBlockingHandRecord(
        db,
        organisationId,
        level.inventoryItemId,
        now,
      ),
      level.productName,
    );
  return inserted
    ? finishIntent(db, organisationId, record, ports, now)
    : repeatRecord(db, organisationId, command, record, ports, now);
}

/** Another bake of the product came first: it waits, or it is a moment old. */
function refuseBlocked(
  other: BakeHandRecord | null,
  productName: string,
): Result<never, BakeCommandError> {
  return other !== null && other.state === "recorded"
    ? refuse(
        "bake_hand_record_recent",
        bakeText(
          "A bake of {pieces} {product} was recorded less than a minute ago, so this one was not recorded. If this is another bake, record it in a minute.",
          { pieces: other.goodPieces, product: productName },
        ),
      )
    : refuse(
        "bake_hand_record_unsettled",
        bakeText(
          "Pantry does not know yet if another bake of {product} was saved. Finish that one first.",
          { product: productName },
        ),
      );
}

/** The same press again, for example after a lost answer. */
function repeatRecord(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  command: Variant<HandBakeCommand, "hand_record">,
  record: BakeHandRecord,
  ports: BakeKitchenPorts,
  now: number,
): Promise<HandBakeResult> {
  if (
    record.inventoryItemId !== command.inventoryItemId ||
    record.plannedPieces !== command.plannedPieces ||
    (record.state === "recording" && record.targetPieces !== command.goodPieces)
  )
    return Promise.resolve(
      refuse(
        "bake_hand_record_taken",
        bakeText("Another bake has this record. Nothing changed."),
      ),
    );
  if (record.state === "recording")
    return finishIntent(db, organisationId, record, ports, now);
  if (record.state === "refused")
    return Promise.resolve(
      refuse(
        "bake_stock_refused",
        bakeText(
          "Commerce refused this bake, and it counts as nothing. Record it again.",
        ),
      ),
    );
  return Promise.resolve({
    ok: true,
    value: { kind: "hand_bake", record, changed: false },
  });
}

/** Sets the good pieces of a recorded bake; the stock takes the difference. */
export async function correctHandBake(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  command: Variant<HandBakeCommand, "hand_correct">,
  ports: BakeKitchenPorts,
  now: number,
): Promise<HandBakeResult> {
  if (!piecesValid(command.goodPieces, 0))
    return refuse(
      "bake_quantity_invalid",
      bakeText("Give the good pieces, from 0 to {max}.", {
        max: MAX_BAKE_PIECES,
      }),
    );
  return changeRecord(
    db,
    organisationId,
    command,
    {
      state: "correcting",
      targetPieces: command.goodPieces,
      // A repeat of the correction that this record took last.
      done: (record) =>
        record.state === "recorded" &&
        record.revision === command.revision + 1 &&
        record.goodPieces === command.goodPieces,
    },
    ports,
    now,
  );
}

/** Takes the pieces of a bake out of the stock and ends its record. */
export function undoHandBake(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  command: Variant<HandBakeCommand, "hand_undo">,
  ports: BakeKitchenPorts,
  now: number,
): Promise<HandBakeResult> {
  return changeRecord(
    db,
    organisationId,
    command,
    {
      state: "undoing",
      targetPieces: 0,
      done: (record) => record.state === "undone",
    },
    ports,
    now,
  );
}

async function changeRecord(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  command: Readonly<{ recordId: string; revision: number; person: BakePerson }>,
  change: Readonly<{
    state: "correcting" | "undoing";
    targetPieces: number;
    /** The record already is what the person asks for. */
    done: (record: BakeHandRecord) => boolean;
  }>,
  ports: BakeKitchenPorts,
  now: number,
): Promise<HandBakeResult> {
  const { person } = command;
  if (!mayDecideBakes(person.role)) return refuseRole();
  let record = await readHandRecord(db, organisationId, command.recordId);
  if (record !== null && isUnsettled(record.state)) {
    // An intent whose answer was lost ends first, under its own key. The
    // same request again asks for nothing more.
    const same =
      record.state === change.state &&
      record.revision === command.revision + 1 &&
      record.targetPieces === change.targetPieces;
    const finished = await finishIntent(db, organisationId, record, ports, now);
    if (same || (!finished.ok && finished.error.code !== "bake_stock_refused"))
      return finished;
    record = await readHandRecord(db, organisationId, command.recordId);
  }
  if (record === null)
    return refuse(
      "bake_hand_record_missing",
      bakeText("This bake does not exist."),
    );
  if (change.done(record))
    return { ok: true, value: { kind: "hand_bake", record, changed: false } };
  const seen = record;
  const move = machineTransition(
    HAND_BAKE_MACHINE,
    record.state,
    change.state === "undoing" ? "undo" : "correct",
    {
      person_may_operate: () => mayDecideBakes(person.role),
      revision_seen: () => seen.revision === command.revision,
    },
  );
  if (!move.allowed)
    return move.refusal.code === "invalid_transition"
      ? refuse(
          "bake_hand_record_ended",
          record.state === "undone"
            ? bakeText("This bake was undone. Nothing changed.")
            : bakeText("This bake was not recorded. Nothing changed."),
        )
      : refuseStale(record);
  if (
    change.state === "correcting" &&
    record.goodPieces === change.targetPieces
  )
    return { ok: true, value: { kind: "hand_bake", record, changed: false } };
  const intent = await writeHandIntent(db, organisationId, record, {
    state: move.to,
    targetPieces: change.targetPieces,
    by: person.userId,
    at: now,
  });
  return intent === null
    ? refuseStale(record)
    : finishIntent(db, organisationId, intent, ports, now);
}

function refuseStale(record: BakeHandRecord): Result<never, BakeCommandError> {
  return refuse(
    "bake_hand_record_stale",
    bakeText(
      "Someone changed this bake after you read it. It had {pieces} good pieces when Pantry looked. Nothing changed.",
      { pieces: record.goodPieces },
    ),
  );
}
