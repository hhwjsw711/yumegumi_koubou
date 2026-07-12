import type { ReactNode } from "react";

type PartFocusLayoutProps = {
  viewer: ReactNode;
  details: ReactNode;
};

export function PartFocusLayout({ viewer, details }: PartFocusLayoutProps) {
  return (
    <div className="part-focus-grid">
      <section>{viewer}</section>
      <aside>{details}</aside>
    </div>
  );
}
