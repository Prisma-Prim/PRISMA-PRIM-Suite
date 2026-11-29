import type { ReactNode } from 'react';

/** Keep inactive stage controls mounted with the same command owner. */
export function ContractStageContent({
  visible,
  children,
}: {
  visible: boolean | undefined;
  children: ReactNode;
}) {
  return visible === undefined ? (
    children
  ) : (
    <div className="clarity-contract-stage-content" hidden={!visible}>
      {children}
    </div>
  );
}
