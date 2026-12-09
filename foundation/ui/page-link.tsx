import type React from "react";
import { Link, useLocation } from "react-router";
import { pageLink } from "./page-address";

/**
 * A link to another page or record. With the chat open, it moves the page
 * beside the chat and keeps the chat open (PRT-01, "Chat beside a page").
 */
export function PageLink(
  props: Readonly<{
    to: string;
    className?: string;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const link = pageLink(useLocation(), props.to);
  return (
    <Link className={props.className} to={link.to} state={link.state}>
      {props.children}
    </Link>
  );
}
