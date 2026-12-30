type QrCorrection = "L" | "M";
type QrCode = Readonly<{
  size: number;
  dark: readonly (readonly [column: number, row: number])[];
}>;

type Grid = Readonly<{ size: number; dark: Uint8Array; fixed: Uint8Array }>;

const VERSION_MAX = 40;
const MASK_COUNT = 8;
const FORMAT_XOR = 0x5412;
const FORMAT_GENERATOR = 0x537;
const VERSION_GENERATOR = 0x1f25;
const FIELD_POLYNOMIAL = 0x11d;
const BYTE_MODE = 0b0100;
const PAD_CODEWORDS = [0xec, 0x11] as const;

const CORRECTIONS = {
  L: {
    formatBits: 1,
    codewordsPerBlock: [
      7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28,
      28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
      30, 30, 30,
    ],
    blocks: [
      1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10,
      12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
    ],
  },
  M: {
    formatBits: 0,
    codewordsPerBlock: [
      10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26,
      26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
      28, 28, 28, 28,
    ],
    blocks: [
      1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17,
      18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
    ],
  },
} as const;

export function qrCode(text: string, correction: QrCorrection): QrCode {
  const bytes = new TextEncoder().encode(text);
  const version = smallestVersion(bytes.length, correction);
  const codewords = withCorrection(
    dataCodewords(bytes, version, correction),
    version,
    correction,
  );
  const grid = emptyGrid(version);
  drawFixedCells(grid, version);
  drawCodewords(grid, codewords);
  const mask = bestMask(grid);
  applyMask(grid, mask);
  drawFormat(grid, correction, mask);
  drawVersion(grid, version);
  return { size: grid.size, dark: darkCells(grid) };
}

function lengthBits(version: number): number {
  return version < 10 ? 8 : 16;
}

function smallestVersion(byteCount: number, correction: QrCorrection): number {
  for (let version = 1; version <= VERSION_MAX; version += 1) {
    const bits = 4 + lengthBits(version) + byteCount * 8;
    if (bits <= dataCodewordCount(version, correction) * 8) return version;
  }
  throw new RangeError(`qr_text_too_long: ${byteCount} bytes`);
}

function codewordCount(version: number): number {
  let cells = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const alignments = Math.floor(version / 7) + 2;
    cells -= (25 * alignments - 10) * alignments - 55;
  }
  if (version >= 7) cells -= 36;
  return Math.floor(cells / 8);
}

function dataCodewordCount(version: number, correction: QrCorrection): number {
  const { codewordsPerBlock, blocks } = CORRECTIONS[correction];
  return (
    codewordCount(version) -
    codewordsPerBlock[version - 1]! * blocks[version - 1]!
  );
}

function dataCodewords(
  bytes: Uint8Array,
  version: number,
  correction: QrCorrection,
): Uint8Array {
  const data = new Uint8Array(dataCodewordCount(version, correction));
  let bitCount = 0;
  const put = (value: number, width: number): void => {
    for (let bit = width - 1; bit >= 0; bit -= 1) {
      if ((value >>> bit) & 1) data[bitCount >>> 3]! |= 0x80 >>> (bitCount & 7);
      bitCount += 1;
    }
  };
  put(BYTE_MODE, 4);
  put(bytes.length, lengthBits(version));
  for (const byte of bytes) put(byte, 8);
  const used = Math.ceil(Math.min(bitCount + 4, data.length * 8) / 8);
  for (let index = used; index < data.length; index += 1)
    data[index] = PAD_CODEWORDS[(index - used) % 2]!;
  return data;
}

function fieldProduct(left: number, right: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >>> 7) * FIELD_POLYNOMIAL);
    product ^= ((right >>> bit) & 1) * left;
  }
  return product;
}

function correctionDivisor(degree: number): Uint8Array {
  const divisor = new Uint8Array(degree);
  divisor[degree - 1] = 1;
  let root = 1;
  for (let step = 0; step < degree; step += 1) {
    for (let index = 0; index < degree; index += 1) {
      divisor[index] = fieldProduct(divisor[index]!, root);
      if (index + 1 < degree) divisor[index]! ^= divisor[index + 1]!;
    }
    root = fieldProduct(root, 2);
  }
  return divisor;
}

function correctionCodewords(
  block: Uint8Array,
  divisor: Uint8Array,
): Uint8Array {
  const remainder = new Uint8Array(divisor.length);
  for (const byte of block) {
    const factor = byte ^ remainder[0]!;
    remainder.copyWithin(0, 1);
    remainder[remainder.length - 1] = 0;
    for (let index = 0; index < divisor.length; index += 1)
      remainder[index]! ^= fieldProduct(divisor[index]!, factor);
  }
  return remainder;
}

function withCorrection(
  data: Uint8Array,
  version: number,
  correction: QrCorrection,
): Uint8Array {
  const rows = CORRECTIONS[correction];
  const blockCount = rows.blocks[version - 1]!;
  const divisor = correctionDivisor(rows.codewordsPerBlock[version - 1]!);
  const shortLength = Math.floor(data.length / blockCount);
  const shortCount = blockCount - (data.length % blockCount);
  const blocks: Uint8Array[] = [];
  const checks: Uint8Array[] = [];
  let start = 0;
  for (let index = 0; index < blockCount; index += 1) {
    const length = shortLength + (index < shortCount ? 0 : 1);
    const block = data.subarray(start, start + length);
    blocks.push(block);
    checks.push(correctionCodewords(block, divisor));
    start += length;
  }
  return new Uint8Array([
    ...interleaved(blocks, shortLength + 1),
    ...interleaved(checks, divisor.length),
  ]);
}

function interleaved(blocks: readonly Uint8Array[], length: number): number[] {
  const codewords: number[] = [];
  for (let index = 0; index < length; index += 1)
    for (const block of blocks)
      if (index < block.length) codewords.push(block[index]!);
  return codewords;
}

function emptyGrid(version: number): Grid {
  const size = version * 4 + 17;
  return {
    size,
    dark: new Uint8Array(size * size),
    fixed: new Uint8Array(size * size),
  };
}

function isDark(grid: Grid, column: number, row: number): boolean {
  return grid.dark[row * grid.size + column] === 1;
}

function setFixed(
  grid: Grid,
  column: number,
  row: number,
  dark: boolean,
): void {
  if (column < 0 || row < 0 || column >= grid.size || row >= grid.size) return;
  grid.dark[row * grid.size + column] = dark ? 1 : 0;
  grid.fixed[row * grid.size + column] = 1;
}

function drawFixedCells(grid: Grid, version: number): void {
  const last = grid.size - 1;
  for (let index = 0; index < grid.size; index += 1) {
    setFixed(grid, 6, index, index % 2 === 0);
    setFixed(grid, index, 6, index % 2 === 0);
  }
  drawRings(grid, 3, 3, 4);
  drawRings(grid, last - 3, 3, 4);
  drawRings(grid, 3, last - 3, 4);
  const centers = alignmentCenters(version);
  for (const column of centers)
    for (const row of centers) {
      const onFinder =
        (column === 6 && row === 6) ||
        (column === 6 && row === last - 6) ||
        (column === last - 6 && row === 6);
      if (!onFinder) drawRings(grid, column, row, 2);
    }
  for (const [column, row] of formatCells(grid.size))
    setFixed(grid, column, row, false);
  setFixed(grid, 8, grid.size - 8, false);
  if (version >= 7)
    for (const [column, row] of versionCells(grid.size))
      setFixed(grid, column, row, false);
}

function drawRings(
  grid: Grid,
  centerColumn: number,
  centerRow: number,
  radius: number,
): void {
  for (let y = -radius; y <= radius; y += 1)
    for (let x = -radius; x <= radius; x += 1) {
      const ring = Math.max(Math.abs(x), Math.abs(y));
      const dark = radius === 4 ? ring !== 2 && ring !== 4 : ring !== 1;
      setFixed(grid, centerColumn + x, centerRow + y, dark);
    }
}

function alignmentCenters(version: number): readonly number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  const centers = [6];
  for (let index = count - 2; index >= 0; index -= 1)
    centers.push(version * 4 + 10 - index * step);
  return centers;
}

function formatCells(size: number): readonly (readonly [number, number])[] {
  const cells: (readonly [number, number])[] = [];
  for (let bit = 0; bit < 15; bit += 1) {
    cells.push([8, bit < 6 ? bit : bit < 8 ? bit + 1 : size - 15 + bit]);
    cells.push([bit < 8 ? size - 1 - bit : bit < 9 ? 7 : 14 - bit, 8]);
  }
  return cells;
}

function versionCells(size: number): readonly (readonly [number, number])[] {
  const cells: (readonly [number, number])[] = [];
  for (let bit = 0; bit < 18; bit += 1) {
    const near = Math.floor(bit / 3);
    const far = size - 11 + (bit % 3);
    cells.push([near, far], [far, near]);
  }
  return cells;
}

function drawCodewords(grid: Grid, codewords: Uint8Array): void {
  let bitIndex = 0;
  for (let right = grid.size - 1; right >= 1; right -= 2) {
    const column = right <= 6 ? right - 1 : right;
    const upward = ((column + 1) & 2) === 0;
    for (let step = 0; step < grid.size; step += 1) {
      const row = upward ? grid.size - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const cell = row * grid.size + column - offset;
        if (grid.fixed[cell] === 1) continue;
        const codeword = codewords[bitIndex >>> 3] ?? 0;
        grid.dark[cell] = (codeword >>> (7 - (bitIndex & 7))) & 1;
        bitIndex += 1;
      }
    }
  }
}

function maskInverts(mask: number, column: number, row: number): boolean {
  const product = column * row;
  switch (mask) {
    case 0:
      return (row + column) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return column % 3 === 0;
    case 3:
      return (row + column) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0;
    case 5:
      return (product % 2) + (product % 3) === 0;
    case 6:
      return ((product % 2) + (product % 3)) % 2 === 0;
    case 7:
      return ((product % 3) + ((row + column) % 2)) % 2 === 0;
    default:
      throw new RangeError(`qr_mask_unknown: ${mask}`);
  }
}

function applyMask(grid: Grid, mask: number): void {
  for (let row = 0; row < grid.size; row += 1)
    for (let column = 0; column < grid.size; column += 1) {
      const cell = row * grid.size + column;
      if (grid.fixed[cell] === 0 && maskInverts(mask, column, row))
        grid.dark[cell]! ^= 1;
    }
}

function bestMask(grid: Grid): number {
  let best = 0;
  let lowest = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < MASK_COUNT; mask += 1) {
    applyMask(grid, mask);
    const penalty = maskPenalty(grid);
    applyMask(grid, mask);
    if (penalty < lowest) {
      lowest = penalty;
      best = mask;
    }
  }
  return best;
}

function maskPenalty(grid: Grid): number {
  let penalty = 0;
  let darkCount = 0;
  for (let row = 0; row < grid.size; row += 1)
    for (let column = 0; column < grid.size; column += 1) {
      const same = equalNeighbours(grid, column, row);
      if (same > 5) penalty += same - 2;
      if (isEvenSquare(grid, column, row)) penalty += 3;
      if (startsFinder(grid, column, row, 1, 0)) penalty += 40;
      if (startsFinder(grid, column, row, 0, 1)) penalty += 40;
      if (isDark(grid, column, row)) darkCount += 1;
    }
  const darkPercent = (100 * darkCount) / (grid.size * grid.size);
  return penalty + (Math.abs(darkPercent - 50) / 5) * 10;
}

function equalNeighbours(grid: Grid, column: number, row: number): number {
  const dark = isDark(grid, column, row);
  let same = -1;
  for (let y = Math.max(row - 1, 0); y <= row + 1 && y < grid.size; y += 1)
    for (
      let x = Math.max(column - 1, 0);
      x <= column + 1 && x < grid.size;
      x += 1
    )
      if (isDark(grid, x, y) === dark) same += 1;
  return same;
}

function isEvenSquare(grid: Grid, column: number, row: number): boolean {
  if (column + 1 >= grid.size || row + 1 >= grid.size) return false;
  const dark = isDark(grid, column, row);
  return (
    isDark(grid, column + 1, row) === dark &&
    isDark(grid, column, row + 1) === dark &&
    isDark(grid, column + 1, row + 1) === dark
  );
}

const FINDER_RUN = [true, false, true, true, true, false, true] as const;

function startsFinder(
  grid: Grid,
  column: number,
  row: number,
  stepColumn: 0 | 1,
  stepRow: 0 | 1,
): boolean {
  const end = FINDER_RUN.length - 1;
  if (column + stepColumn * end >= grid.size) return false;
  if (row + stepRow * end >= grid.size) return false;
  return FINDER_RUN.every(
    (dark, index) =>
      isDark(grid, column + stepColumn * index, row + stepRow * index) === dark,
  );
}

function checkedBits(
  value: number,
  checkWidth: number,
  generator: number,
): number {
  let remainder = value;
  for (let bit = 0; bit < checkWidth; bit += 1)
    remainder =
      (remainder << 1) ^ ((remainder >>> (checkWidth - 1)) * generator);
  return (value << checkWidth) | remainder;
}

function drawFormat(grid: Grid, correction: QrCorrection, mask: number): void {
  const value = (CORRECTIONS[correction].formatBits << 3) | mask;
  const bits = checkedBits(value, 10, FORMAT_GENERATOR) ^ FORMAT_XOR;
  formatCells(grid.size).forEach(([column, row], index) => {
    const bit = Math.floor(index / 2);
    setFixed(grid, column, row, ((bits >>> bit) & 1) === 1);
  });
  setFixed(grid, 8, grid.size - 8, true);
}

function drawVersion(grid: Grid, version: number): void {
  if (version < 7) return;
  const bits = checkedBits(version, 12, VERSION_GENERATOR);
  versionCells(grid.size).forEach(([column, row], index) => {
    const bit = Math.floor(index / 2);
    setFixed(grid, column, row, ((bits >>> bit) & 1) === 1);
  });
}

function darkCells(grid: Grid): readonly (readonly [number, number])[] {
  const cells: (readonly [number, number])[] = [];
  for (let row = 0; row < grid.size; row += 1)
    for (let column = 0; column < grid.size; column += 1)
      if (isDark(grid, column, row)) cells.push([column, row]);
  return cells;
}
