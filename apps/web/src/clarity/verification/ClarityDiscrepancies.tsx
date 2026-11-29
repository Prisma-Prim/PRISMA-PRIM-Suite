import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Discrepancy } from '../../certification/certification-consistency';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityButton } from '../components/ClarityButton';
import { useVerificationCopy } from './verification.copy';
import './verification.css';

function occurrence(entry: Discrepancy) {
  return `${entry.id}:${entry.openedRevision}:${entry.status}`;
}

export function ClarityDiscrepancies({
  open,
  resolved,
  busy,
  renderItem,
}: Readonly<{
  open: readonly Discrepancy[];
  resolved: readonly Discrepancy[];
  busy: boolean;
  renderItem: (entry: Discrepancy) => ReactNode;
}>) {
  const t = useVerificationCopy();
  const { formatNumber } = useInterfaceLocale();
  const [chosen, setChosen] = useState<string>();
  const entries = [...open, ...resolved];
  const index = Math.max(
    entries.findIndex((entry) => occurrence(entry) === chosen),
    0,
  );
  const current = entries[index];
  if (!current) return null;
  const previous = entries[index - 1];
  const next = entries[index + 1];
  return (
    <>
      <div className="clarity-discrepancy-navigation">
        <ClarityButton
          size="small"
          disabled={busy || !previous}
          onClick={() => previous && setChosen(occurrence(previous))}
        >
          <ChevronLeft aria-hidden="true" />
          {t('previous')}
        </ClarityButton>
        <p role="status">
          {formatMessage(t('position'), {
            position: formatNumber(index + 1),
            total: formatNumber(entries.length),
          })}
        </p>
        <ClarityButton
          size="small"
          disabled={busy || !next}
          onClick={() => next && setChosen(occurrence(next))}
        >
          {t('next')}
          <ChevronRight aria-hidden="true" />
        </ClarityButton>
      </div>
      <ol className="clarity-discrepancy-list" start={index + 1}>
        {renderItem(current)}
      </ol>
    </>
  );
}
