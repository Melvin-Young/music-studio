import type { ComponentPropsWithRef } from "react";

export function GlassCard({ className, ...props }: ComponentPropsWithRef<"section">) {
  return <section {...props} className={className ? `glass-card ${className}` : "glass-card"} />;
}
