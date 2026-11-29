import { ArrowLeft, ListChecks } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { useVerificationCopy } from './verification.copy';
import { useAnalysisCopy } from '../../dossier-analysis/analysis-copy';
import './verification.css';

export function OpenDossierAnalysis({
  open,
  disabled,
}: Readonly<{ open: () => void; disabled: boolean }>) {
  const [title] = useAnalysisCopy();
  return (
    <ClarityButton size="small" disabled={disabled} onClick={open}>
      <ListChecks aria-hidden="true" />
      {title}
    </ClarityButton>
  );
}

export function ClarityAnalysisLayout({
  title,
  held,
  status,
  intakeAction,
  intake,
  files,
  history,
  run,
  imports,
  review,
}: Readonly<{
  title: string;
  held: boolean;
  status: ReactNode;
  intakeAction: ReactNode;
  intake: ReactNode;
  files: ReactNode;
  history: ReactNode;
  run: ReactNode;
  imports: ReactNode;
  review: ReactNode;
}>) {
  const t = useVerificationCopy();
  const [verifying, setVerifying] = useState(false);
  const showReview = verifying && review !== null;
  const heading = useRef<HTMLHeadingElement>(null);

  function showVerification(next: boolean) {
    setVerifying(next);
    window.requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: 'start' });
    });
  }

  return (
    <section aria-label={title} className="clarity-analysis">
      <header className="clarity-analysis-header">
        <h2 tabIndex={-1} ref={heading}>
          {showReview ? t('verify') : title}
        </h2>
        {showReview ? (
          <ClarityButton
            variant="quiet"
            onClick={() => showVerification(false)}
            disabled={held}
          >
            <ArrowLeft aria-hidden="true" />
            {t('back')}
          </ClarityButton>
        ) : (
          intakeAction
        )}
      </header>
      {status}
      <div hidden={showReview}>
        {intake}
        <div className="clarity-analysis-grid">
          {files && <ClarityCard>{files}</ClarityCard>}
          {history && <ClarityCard>{history}</ClarityCard>}
        </div>
        {run && (
          <ClarityCard>
            <div className="clarity-analysis-toolbar">
              <h3>{t('analysis')}</h3>
              <ClarityButton
                variant="primary"
                onClick={() => showVerification(true)}
                disabled={held}
              >
                <ListChecks aria-hidden="true" />
                {t('verify')}
              </ClarityButton>
            </div>
            {run}
            {imports}
          </ClarityCard>
        )}
      </div>
      {showReview && review}
    </section>
  );
}
