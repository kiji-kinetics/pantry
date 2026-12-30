import type React from "react";
import { Link, useLocation } from "react-router";
import { pageLink } from "./page-address";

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
