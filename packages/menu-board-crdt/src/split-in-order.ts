export function splitInOrder<T extends Readonly<{ rows: number }>>(values: readonly T[], count: number): T[][] {
  const runs = Math.min(count, values.length);
  if (runs <= 1) return values.length === 0 ? [] : [[...values]];
  const prefix = [0];
  for (const value of values) prefix.push((prefix.at(-1) ?? 0) + value.rows);
  const sum = (from: number, to: number): number => (prefix[to] ?? 0) - (prefix[from] ?? 0);
  const largest = Array.from({ length: runs + 1 }, () => new Array<number>(values.length + 1).fill(Infinity));
  const start = Array.from({ length: runs + 1 }, () => new Array<number>(values.length + 1).fill(0));
  const row0 = largest[0];
  if (row0 !== undefined) row0[0] = 0;
  for (let j = 1; j <= runs; j++)
    for (let i = j; i <= values.length; i++)
      for (let from = j - 1; from < i; from++) {
        const candidate = Math.max(largest[j - 1]?.[from] ?? Infinity, sum(from, i));
        const current = largest[j];
        if (current !== undefined && candidate < (current[i] ?? Infinity)) {
          current[i] = candidate;
          const starts = start[j];
          if (starts !== undefined) starts[i] = from;
        }
      }
  const result: T[][] = [];
  let to = values.length;
  for (let j = runs; j >= 1; j--) {
    const from = start[j]?.[to] ?? 0;
    result.unshift(values.slice(from, to));
    to = from;
  }
  return result;
}
