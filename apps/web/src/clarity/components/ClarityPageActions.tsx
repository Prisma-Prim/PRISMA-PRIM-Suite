import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// The frame supplies the header targets only to the visible screen.
export const ClarityPageActionsTarget = createContext<
  HTMLElement | null | undefined
>(undefined);

export const ClarityPageIntroductionTarget = createContext<
  HTMLElement | null | undefined
>(undefined);

// Outside the frame there is no target, so the content stays in place.
function inHeader(target: HTMLElement | null | undefined, children: ReactNode) {
  if (target === undefined) return children;
  return target && createPortal(children, target);
}

export function ClarityPageActions({
  children,
}: Readonly<{ children: ReactNode }>) {
  return inHeader(useContext(ClarityPageActionsTarget), children);
}

// A screen's own introduction, under the frame title and before its actions.
export function ClarityPageIntroduction({
  children,
}: Readonly<{ children: ReactNode }>) {
  return inHeader(useContext(ClarityPageIntroductionTarget), children);
}
