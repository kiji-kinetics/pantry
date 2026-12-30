const AGENT_EDIT_RECEIPT_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;

export function oldestAnsweringReceiptAt(now: number): number {
  return now - AGENT_EDIT_RECEIPT_RETENTION_MS;
}
