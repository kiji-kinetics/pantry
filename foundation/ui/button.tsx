import React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { withClass } from "./class-name";
import "./button.css";
import { Link, type LinkProps } from "react-router";

type ButtonVariant = "primary" | "secondary" | "danger" | "link";

export type ButtonProps = BaseButton.Props &
  React.RefAttributes<HTMLElement> & {
    /**
     * The role of the action. `primary` is the main action of a page or a
     * dialog, `secondary` each other action, `danger` an action that removes
     * or stops something, and `link` an action that reads as text.
     */
    variant?: ButtonVariant;
    /** `lg` is the main action at the foot of a page or a dialog. */
    size?: "md" | "lg";
  };

/**
 * The Portal button built on Base UI Button
 * (https://base-ui.com/react/components/button). It renders
 * `<button type="button">`; pass `type="submit"` in a form.
 */
export function Button({
  className,
  variant = "secondary",
  size = "md",
  ...props
}: ButtonProps): React.ReactNode {
  return (
    <BaseButton
      className={withClass("pantry-button", className)}
      data-variant={variant}
      data-size={size}
      {...props}
    />
  );
}

/**
 * A link with the look of a `Button`. It opens a page, and it stays a link
 * for a keyboard and a screen reader: use it where the action is "go there",
 * and `Button` where the action changes something here.
 */
export function ButtonLink({
  className,
  variant = "secondary",
  size = "md",
  ...props
}: LinkProps & {
  variant?: ButtonVariant;
  size?: "md" | "lg";
}): React.ReactNode {
  return (
    <Link
      className={
        className === undefined ? "pantry-button" : `pantry-button ${className}`
      }
      data-variant={variant}
      data-size={size}
      {...props}
    />
  );
}
