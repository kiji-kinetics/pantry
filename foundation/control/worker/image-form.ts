import { sha256Hex } from "@kiji-kinetics/std";

const FORM_OVERHEAD_BYTES = 64 * 1024;

type FormImage<TContentType extends string> = Readonly<{
  contentType: TContentType;
  bytes: Uint8Array;
  sha256: string;
}>;

export type ImageFormRead<TContentType extends string> = Readonly<{
  form: FormData;
  image: FormImage<TContentType>;
}>;

export async function readImageForm<TContentType extends string>(
  request: Request,
  rules: Readonly<{
    field: string;
    maxBytes: number;
    contentTypes: readonly TContentType[];
  }>,
): Promise<ImageFormRead<TContentType> | null> {
  if (
    request.body === null ||
    !request.headers.get("content-type")?.startsWith("multipart/form-data")
  )
    return null;
  const limit = new BodyLimit(rules.maxBytes + FORM_OVERHEAD_BYTES);
  let form: FormData;
  try {
    form = await new Response(
      request.body.pipeThrough(
        new TransformStream({ transform: limit.transform.bind(limit) }),
      ),
      { headers: request.headers },
    ).formData();
  } catch {
    return null;
  }
  const file = form.get(rules.field);
  if (
    file === null ||
    typeof file === "string" ||
    !isAllowedType(rules.contentTypes, file.type) ||
    file.size === 0 ||
    file.size > rules.maxBytes
  )
    return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  return {
    form,
    image: { contentType: file.type, bytes, sha256: await sha256Hex(bytes) },
  };
}

function isAllowedType<TContentType extends string>(
  allowed: readonly TContentType[],
  value: string,
): value is TContentType {
  return (allowed as readonly string[]).includes(value);
}

class BodyLimit {
  private bytes = 0;

  constructor(private readonly limit: number) {}

  transform(
    chunk: Uint8Array,
    controller: TransformStreamDefaultController<Uint8Array>,
  ): void {
    this.bytes += chunk.byteLength;
    if (this.bytes > this.limit) throw new Error("image_form_too_large");
    controller.enqueue(chunk);
  }
}
