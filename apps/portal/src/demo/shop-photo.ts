const FOLDER = "../../../storefront/public/products/patisserie";

const FILES = import.meta.glob<string>(
  "../../../storefront/public/products/patisserie/*-320.webp",
  { eager: true, query: "?url&no-inline", import: "default" },
);

export function shopPhoto(name: string): string {
  const path = FILES[`${FOLDER}/${name}-320.webp`];
  if (path === undefined) throw new Error(`No shop photo "${name}".`);
  return new URL(path, window.location.href).href;
}
