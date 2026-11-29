import type { ComponentPropsWithoutRef, ReactNode } from "react";

export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  action,
}: {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  action?: Omit<ComponentPropsWithoutRef<"button">, "type" | "className" | "children">;
}) {
  const details = (
    <>
      {leading}
      <span className="list-row-text">
        <span className="list-row-title">{title}</span>
        {subtitle && <span className="meta">{subtitle}</span>}
      </span>
    </>
  );
  return (
    <div className="list-row">
      {action ? (
        <button {...action} type="button" className="list-row-body">
          {details}
        </button>
      ) : (
        <span className="list-row-body">{details}</span>
      )}
      {trailing}
    </div>
  );
}
