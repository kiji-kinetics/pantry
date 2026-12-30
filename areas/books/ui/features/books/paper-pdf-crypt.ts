import type { PDFDocument, PDFObject, PDFRawStream, PDFRef } from "pdf-lib";

type PdfLib = typeof import("pdf-lib");

const PASSWORD_PADDING = [
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff,
  0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c,
  0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
];
const AES_SALT = [0x73, 0x41, 0x6c, 0x54];

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_TABLE = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a,
  0xa8304613, 0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
  0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340,
  0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8,
  0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c,
  0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa,
  0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92,
  0xffeff47d, 0x85845dd1, 0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
  0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

function md5(input: Uint8Array): Uint8Array {
  const padded = new Uint8Array((((input.length + 8) >> 6) << 6) + 64);
  padded.set(input);
  padded[input.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (input.length * 8) >>> 0, true);
  view.setUint32(
    padded.length - 4,
    Math.floor(input.length / 0x20000000),
    true,
  );
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let offset = 0; offset < padded.length; offset += 64) {
    let [a, b, c, d] = state as [number, number, number, number];
    for (let step = 0; step < 64; step += 1) {
      const round = step >> 4;
      const mix =
        round === 0
          ? (b & c) | (~b & d)
          : round === 1
            ? (d & b) | (~d & c)
            : round === 2
              ? b ^ c ^ d
              : c ^ (b | ~d);
      const word = [step, 5 * step + 1, 3 * step + 5, 7 * step][round]! % 16;
      const sum =
        (a +
          mix +
          MD5_TABLE[step]! +
          view.getUint32(offset + word * 4, true)) >>>
        0;
      const shift = MD5_SHIFTS[round * 4 + (step % 4)]!;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
    }
    state[0] = (state[0]! + a) >>> 0;
    state[1] = (state[1]! + b) >>> 0;
    state[2] = (state[2]! + c) >>> 0;
    state[3] = (state[3]! + d) >>> 0;
  }
  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  state.forEach((value, index) => outView.setUint32(index * 4, value, true));
  return out;
}

function bytes(
  ...parts: readonly ArrayLike<number>[]
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function objectKey(fileKey: Uint8Array, ref: PDFRef): Uint8Array<ArrayBuffer> {
  const { objectNumber: number, generationNumber: generation } = ref;
  const hash = md5(
    bytes(
      fileKey,
      [number & 0xff, (number >> 8) & 0xff, (number >> 16) & 0xff],
      [generation & 0xff, (generation >> 8) & 0xff],
      AES_SALT,
    ),
  );
  return bytes(hash.subarray(0, Math.min(fileKey.length + 5, 16)));
}

async function aesKey(key: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", key, "AES-CBC", false, [
    "encrypt",
    "decrypt",
  ]);
}

function fileKey(pdf: PDFDocument, lib: PdfLib): Uint8Array | null {
  const { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber } = lib;
  const { context } = pdf;
  const handler = context.lookupMaybe(context.trailerInfo.Encrypt, PDFDict);
  const ids = context.lookupMaybe(context.trailerInfo.ID, PDFArray);
  if (handler === undefined || ids === undefined) return null;
  const number = (key: string) =>
    handler.lookupMaybe(PDFName.of(key), PDFNumber)?.asNumber();
  const name = (dict: typeof handler | undefined, key: string) =>
    dict?.lookupMaybe(PDFName.of(key), PDFName)?.asString();
  const filters = handler.lookupMaybe(PDFName.of("CF"), PDFDict);
  const stream = filters?.lookupMaybe(
    PDFName.of(name(handler, "StmF")?.slice(1) ?? ""),
    PDFDict,
  );
  const owner = handler.get(PDFName.of("O"));
  const id = ids.get(0);
  const permissions = number("P");
  const length = (number("Length") ?? 40) / 8;
  if (
    name(handler, "Filter") !== "/Standard" ||
    number("V") !== 4 ||
    number("R") !== 4 ||
    name(stream, "CFM") !== "/AESV2" ||
    permissions === undefined ||
    !(owner instanceof PDFHexString || owner instanceof lib.PDFString) ||
    !(id instanceof PDFHexString || id instanceof lib.PDFString)
  )
    return null;
  const metadata = handler.lookupMaybe(PDFName.of("EncryptMetadata"), PDFBool);
  const permissionBytes = new Uint8Array(4);
  new DataView(permissionBytes.buffer).setInt32(0, permissions | 0, true);
  let hash = md5(
    bytes(
      PASSWORD_PADDING,
      owner.asBytes().subarray(0, 32),
      permissionBytes,
      id.asBytes(),
      metadata?.asBoolean() === false ? [0xff, 0xff, 0xff, 0xff] : [],
    ),
  );
  for (let round = 0; round < 50; round += 1)
    hash = md5(hash.subarray(0, length));
  return hash.subarray(0, length);
}

function handlerEncrypted(stream: PDFRawStream, lib: PdfLib): boolean {
  const { dict, contents } = stream;
  const type = dict.lookupMaybe(lib.PDFName.of("Type"), lib.PDFName);
  const filter = dict.get(lib.PDFName.of("Filter"))?.toString() ?? "";
  return (
    type?.asString() !== "/XRef" &&
    type?.asString() !== "/Metadata" &&
    !/\/Crypt\b/u.test(filter) &&
    contents.length >= 32 &&
    contents.length % 16 === 0
  );
}

async function blankKey(pdf: PDFDocument, lib: PdfLib): Promise<Uint8Array> {
  const key = fileKey(pdf, lib);
  const own = pdf.context
    .enumerateIndirectObjects()
    .filter(
      (entry): entry is [PDFRef, PDFRawStream] =>
        entry[1] instanceof lib.PDFRawStream && handlerEncrypted(entry[1], lib),
    )
    .sort(([, left], [, right]) => left.contents.length - right.contents.length)
    .at(0);
  if (key === null || own === undefined)
    throw new Error(
      "The blank PDF has an encryption that the fill cannot write",
    );
  const [ref, stream] = own;
  try {
    await aes("decrypt", key, ref, stream.contents);
  } catch {
    throw new Error("The blank PDF has a password that the fill cannot use");
  }
  return key;
}

async function aes(
  direction: "encrypt" | "decrypt",
  key: Uint8Array,
  ref: PDFRef,
  data: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const objectAes = await aesKey(objectKey(key, ref));
  if (direction === "decrypt")
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-CBC", iv: bytes(data.subarray(0, 16)) },
        objectAes,
        bytes(data.subarray(16)),
      ),
    );
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-CBC", iv },
    objectAes,
    bytes(data),
  );
  return bytes(iv, new Uint8Array(sealed));
}

function latin1(data: Uint8Array): string {
  let text = "";
  for (let at = 0; at < data.length; at += 0x8000)
    text += String.fromCharCode(...data.subarray(at, at + 0x8000));
  return text;
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const stream = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  return latin1(new Uint8Array(await new Response(stream).arrayBuffer()));
}

const OBJECT_STREAM =
  /(\d+)\s+(\d+)\s+obj\s*<<((?:(?!endobj)[\s\S])*?)>>\s*stream(?:\r\n|\n)/gu;
const DIRECT_LENGTH = /\/Length\s+(\d+)(?!\d|\s+\d+\s+R)/u;
const SPACE = 0x20;

async function openObjectStreams(
  blank: Uint8Array,
  key: Uint8Array,
  lib: PdfLib,
): Promise<Readonly<{ bytes: Uint8Array; inner: readonly number[] }> | null> {
  const text = latin1(blank);
  const parts: Uint8Array[] = [];
  const inner: number[] = [];
  let done = 0;
  for (const match of text.matchAll(OBJECT_STREAM)) {
    const [header, number, generation, dict] = match;
    if (!/\/Type\s*\/ObjStm\b/u.test(dict!)) continue;
    const length = DIRECT_LENGTH.exec(dict!);
    if (
      length === null ||
      !/\/Filter\s*\/FlateDecode\b/u.test(dict!) ||
      /\/DecodeParms|\/Filter\s*\[/u.test(dict!)
    )
      throw new Error(
        "The blank PDF has an object stream that the fill cannot read",
      );
    const start = match.index + header.length;
    const sealed = Number(length[1]);
    const ref = lib.PDFRef.of(Number(number), Number(generation));
    const plain = await aes(
      "decrypt",
      key,
      ref,
      blank.subarray(start, start + sealed),
    );
    const first = Number(/\/First\s+(\d+)/u.exec(dict!)?.[1] ?? "0");
    const pairs = (await inflate(plain)).slice(0, first).trim().split(/\s+/u);
    for (let at = 0; at + 1 < pairs.length; at += 2)
      inner.push(Number(pairs[at]));
    const width = length[0].length - "/Length ".length;
    parts.push(
      blank.subarray(done, match.index),
      Uint8Array.from(
        header.replace(
          DIRECT_LENGTH,
          `/Length ${String(plain.length).padStart(width, "0")}`,
        ),
        (character) => character.charCodeAt(0),
      ),
      plain,
      new Uint8Array(sealed - plain.length).fill(SPACE),
    );
    done = start + sealed;
  }
  if (parts.length === 0) return null;
  parts.push(blank.subarray(done));
  return { bytes: bytes(...parts), inner };
}

export type OpenBlank = Readonly<{
  pdf: PDFDocument;
  seal: () => Promise<void>;
}>;

export async function openBlank(
  blank: Uint8Array,
  lib: PdfLib,
): Promise<OpenBlank> {
  const options = { ignoreEncryption: true, updateMetadata: false };
  const read = await lib.PDFDocument.load(blank, options);
  if (!read.isEncrypted) return { pdf: read, seal: async () => {} };
  const key = await blankKey(read, lib);
  const opened = await openObjectStreams(blank, key, lib);
  const pdf =
    opened === null ? read : await lib.PDFDocument.load(opened.bytes, options);
  return {
    pdf,
    seal: async () => {
      for (const number of opened?.inner ?? []) {
        const ref = lib.PDFRef.of(number, 0);
        const object = pdf.context.lookup(ref);
        if (object !== undefined)
          pdf.context.assign(ref, await sealStrings(object, key, ref, lib));
      }
      await sealAddedStreams(pdf, key, lib);
    },
  };
}

async function sealStrings(
  object: PDFObject,
  key: Uint8Array,
  ref: PDFRef,
  lib: PdfLib,
): Promise<PDFObject> {
  if (object instanceof lib.PDFString || object instanceof lib.PDFHexString) {
    const sealed = await aes("encrypt", key, ref, object.asBytes());
    return lib.PDFHexString.of(
      [...sealed].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
    );
  }
  if (object instanceof lib.PDFDict)
    for (const [name, value] of object.entries())
      object.set(name, await sealStrings(value, key, ref, lib));
  if (object instanceof lib.PDFArray)
    for (let index = 0; index < object.size(); index += 1)
      object.set(index, await sealStrings(object.get(index), key, ref, lib));
  return object;
}

async function sealAddedStreams(
  pdf: PDFDocument,
  key: Uint8Array,
  lib: PdfLib,
): Promise<void> {
  for (const [ref, object] of pdf.context.enumerateIndirectObjects())
    if (object instanceof lib.PDFContentStream)
      pdf.context.assign(
        ref,
        lib.PDFRawStream.of(
          object.dict,
          await aes("encrypt", key, ref, object.getContents()),
        ),
      );
}
