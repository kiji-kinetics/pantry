export type CountRow = Record<string, SqlStorageValue> & {
  readonly count: number;
};
