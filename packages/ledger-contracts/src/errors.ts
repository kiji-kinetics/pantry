// The refusals of the ledger engine. Each route answers a refusal as
// `{ code, message }` with the status of its code.

export const LEDGER_ERROR_STATUS = {
  request_invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  books_not_found: 404,
  /** The erase of the books runs; a repeat of the erase goes on. */
  books_erasing: 409,
  /** The books were erased. The id is never used again. */
  books_erased: 410,
  entry_not_found: 404,
  document_not_found: 404,
  books_already_provisioned: 409,
  books_already_set_up: 409,
  books_not_set_up: 409,
  entry_unbalanced: 422,
  entry_line_invalid: 422,
  account_unknown: 422,
  account_exists: 409,
  sub_account_unknown: 422,
  sub_account_exists: 409,
  tax_category_unknown: 422,
  invoice_state_invalid: 422,
  period_closed: 409,
  period_before_books: 422,
  period_not_open: 409,
  period_not_ended: 409,
  /** The month is closing: it takes only the entries of its close. */
  period_closing: 409,
  /** A finish or a stop of a close, and the month is not closing. */
  period_not_closing: 409,
  /** A balance of the proof of a close differs from the books. */
  close_proof_mismatch: 409,
  /** Another attempt holds the close of the month. */
  close_running: 409,
  /** A draft of the month waits: the close does not finish. */
  close_rows_waiting: 409,
  /** A different request under the source key of a posted entry. */
  source_conflict: 409,
  entry_already_reversed: 409,
  entry_is_reversal: 409,
  entry_not_reversed: 409,
  entry_already_replaced: 409,
  replacement_source_mismatch: 422,
  document_too_large: 413,
  document_already_linked: 409,
  draft_not_found: 404,
  /** A different draft request under the source of an existing draft. */
  draft_exists: 409,
  /** The draft was posted or set aside. */
  draft_not_waiting: 409,
  /** The person saw an older version of the draft. */
  decision_stale: 409,
  /** The books changed between two pages of an export; start it again. */
  export_stale: 409,
  /** A document that a later version already replaces. */
  document_already_replaced: 409,
  /** No such line in the entry of a clearing link. */
  clearing_line_not_found: 404,
  /** The two lines differ in account or sub-account, or are on one side. */
  clearing_lines_mismatch: 422,
  /** An entry of a clearing link is not live. */
  clearing_entry_not_live: 409,
  /** The links of a line would exceed its amount. */
  clearing_exceeds_line: 409,
  /** A different clearing call under the key of an earlier one. */
  clearing_key_conflict: 409,
  /** No such fixed entry. */
  fixed_entry_not_found: 404,
  /** A different fixed entry under the key of an earlier one. */
  fixed_entry_key_conflict: 409,
  /** The fixed entry was ended from another month. */
  fixed_entry_ended: 409,
  /** The end would leave an entry of the fixed entry in a month after it. */
  fixed_entry_posted: 409,
  /** A repayment schedule whose rows do not add up. */
  fixed_entry_schedule_invalid: 422,
  /** No such fixed asset. */
  fixed_asset_not_found: 404,
  /** A different fixed asset under the key of an earlier one. */
  fixed_asset_key_conflict: 409,
  /** The terms of the write-off of a fixed asset do not fit its method. */
  fixed_asset_invalid: 422,
  /** The asset was taken out of use before. */
  fixed_asset_retired: 409,
  /** A live write-off entry of the asset is in the year of the date or later. */
  fixed_asset_written_off: 409,
  /** A write-off above the limit of the year. */
  depreciation_over_limit: 422,
  /** Not a business year of the books. */
  year_not_found: 404,
  /** A month of the year, or an earlier year, is not closed. */
  year_months_open: 409,
  /** A draft of the year still waits for a person. */
  year_drafts_waiting: 409,
  /** A check of the year close is not done. */
  year_checks_open: 409,
  /** The business year is closed. */
  year_closed: 409,
  /** No account with statements for this account and sub-account. */
  statement_account_unknown: 404,
  /** The kind or the closing day of an account that has lines already. */
  statement_account_has_lines: 409,
  /** A line whose balance does not follow from the line before it. */
  statement_lines_invalid: 422,
  /** No such statement line. */
  statement_line_not_found: 404,
  /** The entry is not live, or has no line of the statement's account. */
  statement_entry_invalid: 422,
  /** The matches of a line would exceed its amount. */
  statement_match_exceeds_line: 409,
  /** A different match call under the key of an earlier one. */
  statement_match_key_conflict: 409,
} as const;

export type LedgerErrorCode = keyof typeof LEDGER_ERROR_STATUS;

export function isLedgerErrorCode(value: unknown): value is LedgerErrorCode {
  return typeof value === "string" && Object.hasOwn(LEDGER_ERROR_STATUS, value);
}

export type LedgerRefusal = Readonly<{
  code: LedgerErrorCode;
  message: string;
}>;

/** A document file is at most 10 MB. */
export const LEDGER_DOCUMENT_BYTE_LIMIT = 10 * 1024 * 1024;
