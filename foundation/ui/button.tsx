import React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { withClass } from "./class-name";
import "./button.css";
import { Link, type LinkProps } from "react-router";

type ButtonVariant = "primary" | "secondary" | "danger" | "link";

export type ButtonProps = BaseButton.Props &
  React.RefAttributes<HTMLElement> & {
    variant?: ButtonVariant;
    size?: "md" | "lg";
  };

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
