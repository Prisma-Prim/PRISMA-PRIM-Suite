import { useId, type ReactNode } from 'react';

/** A white surface with a fine border; with a title it is a named region. */
export function ClarityCard({
  title,
  actions,
  children,
}: Readonly<{
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}>) {
  const titleId = useId();
  if (title === undefined)
    return (
      <div className="clarity-card">
        {actions && <div className="clarity-card-actions">{actions}</div>}
        {children}
      </div>
    );
  return (
    <section className="clarity-card" aria-labelledby={titleId}>
      <div className="clarity-card-head">
        <h2 id={titleId}>{title}</h2>
        {actions && <div className="clarity-card-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
