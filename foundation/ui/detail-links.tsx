import React from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import "./detail-links.css";

export type DetailLink = Readonly<{ label: string; to: string }>;

export function DetailLinks(
  props: Readonly<{ links: readonly DetailLink[] }>,
): React.ReactNode {
  if (props.links.length === 0) return null;
  return (
    <ul className="detail-links">
      {props.links.map((link) => (
        <li key={link.to}>
          <Link to={link.to}>
            {link.label}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
