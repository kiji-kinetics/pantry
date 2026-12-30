import type * as React from "react";

import "./identity-tile.css";

export type IdentityTileProps = Readonly<{
  organisationId: string;
  name: string;
  logoUrl: string | null;
  className?: string;
}>;

export function IdentityTile(props: IdentityTileProps): React.ReactNode {
  const className =
    props.className === undefined
      ? "identity-tile"
      : `identity-tile ${props.className}`;
  if (props.logoUrl !== null)
    return (
      <span className={className} data-kind="logo" aria-hidden="true">
        <img src={props.logoUrl} alt="" loading="lazy" decoding="async" />
      </span>
    );
  return (
    <span
      className={className}
      data-kind="colour"
      data-family={identityFamily(props.organisationId)}
      aria-hidden="true"
    >
      <span className="identity-tile-initials">
        {identityInitials(props.name)}
      </span>
    </span>
  );
}

function identityInitials(name: string): string {
  return name
    .split(/\s+/u)
    .map(firstLetter)
    .filter((letter) => letter !== "")
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase();
}

function firstLetter(word: string): string {
  return /[\p{L}\p{N}]/u.exec(word)?.[0] ?? "";
}

const IDENTITY_FAMILIES = [
  "rose",
  "apricot",
  "butter",
  "sage",
  "teal",
  "sky",
  "lavender",
  "orchid",
] as const;

type IdentityFamily = (typeof IDENTITY_FAMILIES)[number];

function identityFamily(organisationId: string): IdentityFamily {
  return (
    IDENTITY_FAMILIES[fnv1a(organisationId) % IDENTITY_FAMILIES.length] ??
    "rose"
  );
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}
