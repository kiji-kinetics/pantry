export async function shrinkFailure(
  parts: readonly string[],
  partsOfFailure: (
    keep: ReadonlySet<string>,
  ) => Promise<readonly string[] | undefined>,
  maxRuns: number,
): Promise<readonly string[]> {
  let left = parts;
  let size = Math.max(1, Math.ceil(left.length / 2));
  let start = 0;
  let removed = false;
  for (let runs = 0; runs < maxRuns && left.length > 0; runs += 1) {
    if (start >= left.length) {
      if (size === 1 && !removed) break;
      size = Math.max(1, Math.min(Math.ceil(size / 2), left.length));
      start = 0;
      removed = false;
    }
    const keep = new Set([
      ...left.slice(0, start),
      ...left.slice(start + size),
    ]);
    const failing = await partsOfFailure(keep);
    if (failing === undefined) {
      start += size;
      continue;
    }
    left = failing.filter((part) => keep.has(part));
    removed = true;
  }
  return left;
}
