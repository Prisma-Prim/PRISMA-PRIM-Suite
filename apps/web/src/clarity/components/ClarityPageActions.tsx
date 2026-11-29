import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// The frame supplies the header target only to the visible screen.
export const ClarityPageActionsTarget = createContext<
  HTMLElement | null | undefined
>(undefined);

export function ClarityPageActions({
  children,
}: Readonly<{ children: ReactNode }>) {
  const target = useContext(ClarityPageActionsTarget);
  if (target === undefined) return children;
  return target && createPortal(children, target);
}
