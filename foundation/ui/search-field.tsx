import React from "react";
import { Search } from "lucide-react";
import "./search-field.css";

/*
 * The Portal search field: the search icon and one text input in a field of
 * the Portal look. The page gives the width through `className`. The label
 * is the name for a screen reader, and the hint when no `placeholder` is set.
 */
export function SearchField({
  label,
  className,
  placeholder,
  ...input
}: Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "aria-label" | "className"
> &
  Readonly<{ label: string; className?: string }>): React.ReactElement {
  return (
    <label
      className={
        className === undefined
          ? "pantry-search-field"
          : `pantry-search-field ${className}`
      }
    >
      <Search size={14} aria-hidden="true" />
      <input
        {...input}
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
      />
    </label>
  );
}
