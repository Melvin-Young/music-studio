import type { ComponentPropsWithoutRef } from "react";

type PillButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: "primary" | "secondary" | "destructive";
};

export function PillButton({
  type = "button",
  variant = "secondary",
  className,
  ...props
}: PillButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={className ? `pill-button ${className}` : "pill-button"}
      data-variant={variant}
    />
  );
}
