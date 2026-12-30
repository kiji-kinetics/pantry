import {
  CommerceAdminClient,
  PATISSERIE_ITEMS,
  attachFirstProductPhotos,
  patisserieProductId,
  type ProductPhotoFile,
} from "@kiji-kinetics/commerce-client";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clientFailure,
  commerceTarget,
  isMainModule,
} from "./merchant-script.ts";

const STOREFRONT_PHOTOS = fileURLToPath(
  new URL(
    "../../../apps/storefront/public/products/patisserie/",
    import.meta.url,
  ),
);

if (isMainModule(import.meta.url)) await main();

async function main(): Promise<void> {
  const { merchantId, directory } = parseArguments(process.argv.slice(2));
  const client = new CommerceAdminClient(commerceTarget(process.env));
  const { photos, withoutFile } = await readPatisseriePhotos(directory);
  const result = await attachFirstProductPhotos(client, merchantId, photos);
  if (!result.ok) throw clientFailure("photo setup", result);
  process.stdout.write(
    `${JSON.stringify({ ...result.value, withoutFile }, null, 2)}\n`,
  );
  if (result.value.refused.length > 0) process.exitCode = 1;
}

export async function readPatisseriePhotos(directory: string): Promise<
  Readonly<{
    photos: readonly ProductPhotoFile[];
    withoutFile: readonly string[];
  }>
> {
  const photos: ProductPhotoFile[] = [];
  const withoutFile: string[] = [];
  for (const item of PATISSERIE_ITEMS) {
    const bytes = await readFile(join(directory, `${item.slug}.webp`)).catch(
      () => null,
    );
    if (bytes === null) {
      withoutFile.push(item.slug);
      continue;
    }
    photos.push({
      productId: patisserieProductId(item),
      mediaId: `media_patisserie_${item.slug}`,
      altText: item.title,
      contentType: "image/webp",
      bytes,
    });
  }
  return { photos, withoutFile };
}

function parseArguments(
  argv: readonly string[],
): Readonly<{ merchantId: string; directory: string }> {
  const values = new Map<string, string>();
  const start = argv[0] === "--" ? 1 : 0;
  for (let index = start; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === undefined || value === undefined || !flag.startsWith("--")) {
      throw new Error(
        "Usage: attach:patisserie-photos --merchant <merchant_id> [--photos <directory>]",
      );
    }
    values.set(flag, value);
  }
  const merchantId = values.get("--merchant");
  if (
    merchantId === undefined ||
    !/^merchant_[A-Za-z0-9_]+$/u.test(merchantId)
  ) {
    throw new Error("--merchant must be a merchant_ identity");
  }
  return { merchantId, directory: values.get("--photos") ?? STOREFRONT_PHOTOS };
}
