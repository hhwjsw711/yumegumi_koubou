import type { ReactNode } from "react";

type SectionCardProps = {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
};

export function SectionCard({
  title,
  subtitle,
  actions,
  className,
  children,
}: SectionCardProps) {
  return (
    <section className={`panel section-card ${className ?? ""}`.trim()}>
      {(title || subtitle || actions) && (
        <header className="section-header">
          <div>
            {title && <h2 className="section-title">{title}</h2>}
            {subtitle && <p className="section-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="section-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
