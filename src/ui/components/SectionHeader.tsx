import type { ReactNode } from "react";

export function SectionHeader({
  title,
  detail,
  className,
  children,
}: {
  title: string;
  detail?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={className ? `section-header ${className}` : "section-header"}>
      <h2>{title}</h2>
      {detail && <span className="meta">{detail}</span>}
      {children}
    </div>
  );
}
