import type { ReactNode } from "react";

type WorkspaceLayoutProps = {
  left: ReactNode;
  center: ReactNode;
  right: ReactNode;
};

export function WorkspaceLayout({
  left,
  center,
  right,
}: WorkspaceLayoutProps) {
  return (
    <div className="workspace-grid">
      <aside className="workspace-column workspace-column-left">{left}</aside>
      <section className="workspace-column workspace-column-center">{center}</section>
      <aside className="workspace-column workspace-column-right">{right}</aside>
    </div>
  );
}
