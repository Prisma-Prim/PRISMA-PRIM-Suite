import type { ReactNode } from 'react';
import { useClarityComponentCopy } from './clarity-components.copy';

/** Nothing to show yet: says so plainly and offers the next useful action. */
export function ClarityEmptyState({
  title,
  children,
  action,
}: Readonly<{ title: string; children?: ReactNode; action?: ReactNode }>) {
  return (
    <div className="clarity-state">
      <p className="clarity-state-title">{title}</p>
      {children}
      {action}
    </div>
  );
}

/** A read in progress, announced politely. */
export function ClarityLoadingState({ label }: Readonly<{ label?: string }>) {
  const copy = useClarityComponentCopy();
  return (
    <div className="clarity-state" role="status">
      <span className="clarity-spinner" aria-hidden="true" />
      <p className="clarity-state-title">{label ?? copy.loading}</p>
    </div>
  );
}

/** A failed or refused read, announced at once, with its retry when one exists. */
export function ClarityErrorState({
  title,
  children,
  action,
}: Readonly<{ title: string; children?: ReactNode; action?: ReactNode }>) {
  return (
    <div className="clarity-state clarity-state--error" role="alert">
      <p className="clarity-state-title">{title}</p>
      {children}
      {action}
    </div>
  );
}
