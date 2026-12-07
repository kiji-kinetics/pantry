import type * as React from "react";

import "./identity-tile.css";

export type IdentityTileProps = Readonly<{
  /**
   * The id of the organisation, also on the tile of one of its workspaces.
   * A tile with no logo takes its colour from it, so an organisation and its
   * workspaces share one colour, and a rename keeps it.
   */
  organisationId: string;
  /**
   * The name of the organisation or workspace. A tile with no logo shows its
   * initials, so two tiles in one colour still look different.
   */
  name: string;
  /** The uploaded logo, or null for the colour tile. */
  logoUrl: string | null;
  size?: "md" | "sm";
  className?: string;
}>;

/**
 * The tile of an organisation or a workspace: its own logo, or a flat pastel
 * tile with the initials of its name. The colour comes from the organisation
 * id, so the same organisation has the same colour on every screen, and its
 * workspaces have it too.
 */
export function IdentityTile(props: IdentityTileProps): React.ReactNode {
  const className = [
    "identity-tile",
    props.size === "sm" ? "identity-tile-sm" : null,
    props.className ?? null,
  ]
    .filter((part) => part !== null)
    .join(" ");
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

/**
 * The first letter of the first two words of a name, in capitals: "Nuki
 * Inc." gives "NI" and "Atelier" gives "A". A word with no letter or digit,
 * such as "&", gives nothing.
 */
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

/**
 * The colour families of the tiles, about 45 degrees of hue apart. Their
 * fill and ink are the `--pantry-identity-*` variables of
 * packages/frontend-themes/pastels.css.
 */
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
