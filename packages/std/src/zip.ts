// A ZIP file as a stream, one file at a time: the memory holds one file, not
// the archive. Each file is stored with no compression (a photo or a PDF is
// compressed already), and its CRC-32 and sizes are in its local header, so
// each reader opens it, also one that reads the local headers only. Names are
// UTF-8 (flag bit 11). The same files at the same times give the same bytes.
//
// The archive stays inside the limits of the classic format: at most 65,535
// files and 4 GiB. A file that would pass a limit stops the stream with an
// error, so a reader never gets a broken archive that looks whole.

export type ZipFile = Readonly<{
  /** A relative path with `/` between folders, such as `documents/a.jpg`. */
  path: string;
  bytes: Uint8Array;
  /** The local time of the file, `YYYY-MM-DDTHH:MM:SS`, from 1980 to 2107. */
  modified: string;
}>;

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const VERSION = 20;
const UTF8_NAMES = 0x0800;
const MAX_FILES = 0xffff;
const MAX_OFFSET = 0xffffffff;
const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/u;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1)
    crc = CRC_TABLE[(crc ^ bytes[index]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(modified: string): Readonly<{ time: number; date: number }> {
  const match = LOCAL_TIME.exec(modified);
  if (match === null) throw new Error("zip_time_invalid");
  const [year, month, day, hour, minute, second] = match
    .slice(1)
    .map(Number) as [number, number, number, number, number, number];
  if (year < 1980 || year > 2107) throw new Error("zip_time_invalid");
  return {
    time: (hour << 11) | (minute << 5) | Math.floor(second / 2),
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function checkedPath(path: string): Uint8Array {
  if (
    path === "" ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").some((part) => part === "" || part === "." || part === "..")
  )
    throw new Error("zip_path_invalid");
  const name = new TextEncoder().encode(path);
  if (name.length > 0xffff) throw new Error("zip_path_invalid");
  return name;
}

type CentralRecord = Readonly<{
  name: Uint8Array;
  crc: number;
  size: number;
  time: number;
  date: number;
  offset: number;
}>;

function localHeader(record: CentralRecord): Uint8Array {
  const bytes = new Uint8Array(30 + record.name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, LOCAL_HEADER, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, UTF8_NAMES, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, record.time, true);
  view.setUint16(12, record.date, true);
  view.setUint32(14, record.crc, true);
  view.setUint32(18, record.size, true);
  view.setUint32(22, record.size, true);
  view.setUint16(26, record.name.length, true);
  view.setUint16(28, 0, true);
  bytes.set(record.name, 30);
  return bytes;
}

function centralDirectory(records: readonly CentralRecord[], start: number) {
  const size = records.reduce((sum, each) => sum + 46 + each.name.length, 0);
  if (start + size + 22 > MAX_OFFSET) throw new Error("zip_too_large");
  const bytes = new Uint8Array(size + 22);
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const record of records) {
    view.setUint32(at, CENTRAL_HEADER, true);
    view.setUint16(at + 4, VERSION, true);
    view.setUint16(at + 6, VERSION, true);
    view.setUint16(at + 8, UTF8_NAMES, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, record.time, true);
    view.setUint16(at + 14, record.date, true);
    view.setUint32(at + 16, record.crc, true);
    view.setUint32(at + 20, record.size, true);
    view.setUint32(at + 24, record.size, true);
    view.setUint16(at + 28, record.name.length, true);
    // Extra field, comment, disk, internal and external attributes: none.
    view.setUint32(at + 42, record.offset, true);
    bytes.set(record.name, at + 46);
    at += 46 + record.name.length;
  }
  view.setUint32(at, END_OF_DIRECTORY, true);
  view.setUint16(at + 8, records.length, true);
  view.setUint16(at + 10, records.length, true);
  view.setUint32(at + 12, size, true);
  view.setUint32(at + 16, start, true);
  return bytes;
}

/**
 * The ZIP archive of the files, in their order. Each pull reads one file of
 * `files` and gives its header and bytes; the last pull gives the directory.
 */
export function zipStream(
  files: AsyncIterable<ZipFile>,
): ReadableStream<Uint8Array> {
  const iterator = files[Symbol.asyncIterator]();
  const records: CentralRecord[] = [];
  const paths = new Set<string>();
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done === true) {
        controller.enqueue(centralDirectory(records, offset));
        controller.close();
        return;
      }
      const file = next.value;
      if (paths.has(file.path)) throw new Error("zip_path_repeated");
      paths.add(file.path);
      if (records.length === MAX_FILES) throw new Error("zip_too_many_files");
      const record: CentralRecord = {
        name: checkedPath(file.path),
        crc: crc32(file.bytes),
        size: file.bytes.length,
        ...dosTime(file.modified),
        offset,
      };
      const header = localHeader(record);
      if (offset + header.length + file.bytes.length > MAX_OFFSET)
        throw new Error("zip_too_large");
      records.push(record);
      offset += header.length + file.bytes.length;
      controller.enqueue(header);
      if (file.bytes.length > 0) controller.enqueue(file.bytes);
    },
    async cancel(reason) {
      await iterator.return?.(reason);
    },
  });
}
