export type CommerceSqlValue = string | number | null;

type CommerceRunResult = Readonly<{ changes: number }>;

export type CountRow = Readonly<{ count: number }>;

export interface CommerceStatement {
  get<Row extends object>(
    ...bindings: readonly CommerceSqlValue[]
  ): Row | undefined;
  all<Row extends object>(
    ...bindings: readonly CommerceSqlValue[]
  ): readonly Row[];
  run(...bindings: readonly CommerceSqlValue[]): CommerceRunResult;
}

export function merchantExists(
  database: CommerceDatabase,
  merchantId: string,
): boolean {
  return (
    database
      .prepare("SELECT 1 AS present FROM merchant WHERE merchant_id = ?")
      .get<Readonly<{ present: number }>>(merchantId) !== undefined
  );
}

export interface CommerceDatabase {
  exec(query: string): void;
  prepare(query: string): CommerceStatement;
  transaction<Result>(operation: () => Result): Result;
  close(): void;
}
