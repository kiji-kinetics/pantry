import React from "react";
import { Search } from "lucide-react";
import "./search-field.css";

export function SearchField({
  label,
  className,
  placeholder,
  size = "md",
  ...input
}: Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "aria-label" | "className" | "size"
> &
  Readonly<{
    label: string;
    className?: string;
    size?: "md" | "lg";
  }>): React.ReactElement {
  return (
    <label
      data-size={size}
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
