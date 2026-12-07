/*
 * The storefront's own product photos, in
 * `apps/storefront/public/products/patisserie/`. The build copies each file.
 * `no-inline` keeps each address an http address: the build makes a `data:`
 * address of a small file, and the photo check of a control read refuses one
 * (the Menu Designer board then shows no photo and no price).
 */
const FOLDER = "../../../storefront/public/products/patisserie";

const FILES = import.meta.glob<string>(
  "../../../storefront/public/products/patisserie/*-320.webp",
  { eager: true, query: "?url&no-inline", import: "default" },
);

/** The address of one storefront product photo, by its file name. */
export function shopPhoto(name: string): string {
  const path = FILES[`${FOLDER}/${name}-320.webp`];
  if (path === undefined) throw new Error(`No shop photo "${name}".`);
  return new URL(path, window.location.href).href;
}
