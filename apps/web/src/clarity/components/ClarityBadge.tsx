import type { ReactNode } from 'react';

export type ClarityTone =
  'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

/**
 * A chip or status badge. Its text states the status; the tone only adds
 * colour. The prism colours stay reserved for the seven deal stages.
 */
export function ClarityBadge({
  tone = 'neutral',
  children,
}: Readonly<{ tone?: ClarityTone; children: ReactNode }>) {
  return (
    <span className={`clarity-badge clarity-badge--${tone}`}>{children}</span>
  );
}
