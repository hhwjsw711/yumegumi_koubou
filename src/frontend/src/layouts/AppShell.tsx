import type { ReactNode } from "react";

type AppShellProps = {
  header: ReactNode;
  children: ReactNode;
};

export function AppShell({ header, children }: AppShellProps) {
  return (
    <div className="app-shell">
      {header}
      <main className="page-body">{children}</main>
    </div>
  );
}
