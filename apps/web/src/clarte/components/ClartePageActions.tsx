import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// The frame supplies the header target only to the visible screen.
export const ClartePageActionsTarget = createContext<
  HTMLElement | null | undefined
>(undefined);

export function ClartePageActions({
  children,
}: Readonly<{ children: ReactNode }>) {
  const target = useContext(ClartePageActionsTarget);
  if (target === undefined) return children;
  return target && createPortal(children, target);
}
