import type { CertificationRegistry } from '../../certification/use-certification-registry';
import { useClarityCertificationCopy } from './clarity-certification.copy';

export function ClarityClosing({
  registry,
  busy,
  step,
}: {
  registry: CertificationRegistry;
  busy: boolean;
  step: Exclude<
    Parameters<CertificationRegistry['closing']['render']>[1],
    'all' | undefined
  >;
}) {
  const copy = useClarityCertificationCopy();
  return (
    <div className="clarity-case-close-flow">
      {registry.closing.render(busy, step, { reviewItem: copy('reviewItem') })}
    </div>
  );
}
