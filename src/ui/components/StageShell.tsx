import type { ReactNode } from "react";

export function StageShell({
  header,
  children,
  dock,
}: {
  header: ReactNode;
  children: ReactNode;
  dock: ReactNode;
}) {
  return (
    <div className="workspace">
      {header}
      <div className="panel-wrap">{children}</div>
      {dock}
    </div>
  );
}
