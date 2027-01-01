import { booksEntries } from "@kiji-kinetics/area-books-contract/server/books-entries";

export function receiptLimitCommand(receiptPostLimit: number) {
  return {
    family: "books_receipt_limit" as const,
    change: { receiptPostLimit, previousLimit: 3_000 },
  };
}

export function recordReceiptLimits(): number[] {
  const limits: number[] = [];
  const unused = (): Promise<never> =>
    Promise.reject(new Error("This test changes the receipt limit only."));
  booksEntries.register({
    reverseEntry: unused,
    adoptOfficeRule: unused,
    postPayouts: unused,
    addFixedEntry: unused,
    payBills: unused,
    addAsset: unused,
    closeYear: unused,
    setReceiptPostLimit: ({ receiptPostLimit }) => {
      limits.push(receiptPostLimit);
      return Promise.resolve({ ok: true, value: true });
    },
  });
  return limits;
}
