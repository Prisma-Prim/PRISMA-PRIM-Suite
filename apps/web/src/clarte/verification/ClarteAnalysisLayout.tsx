import { ArrowLeft, ListChecks } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteCard } from '../components/ClarteCard';
import { useVerificationCopy } from './verification.copy';
import { useAnalysisCopy } from '../../dossier-analysis/analysis-copy';
import './verification.css';

export function OpenDossierAnalysis({
  open,
  disabled,
}: Readonly<{ open: () => void; disabled: boolean }>) {
  const [title] = useAnalysisCopy();
  return (
    <ClarteButton size="small" disabled={disabled} onClick={open}>
      <ListChecks aria-hidden="true" />
      {title}
    </ClarteButton>
  );
}

export function ClarteAnalysisLayout({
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
    <section aria-label={title} className="clarte-analysis">
      <header className="clarte-analysis-header">
        <h2 tabIndex={-1} ref={heading}>
          {showReview ? t('verify') : title}
        </h2>
        {showReview ? (
          <ClarteButton
            variant="quiet"
            onClick={() => showVerification(false)}
            disabled={held}
          >
            <ArrowLeft aria-hidden="true" />
            {t('back')}
          </ClarteButton>
        ) : (
          intakeAction
        )}
      </header>
      {status}
      <div hidden={showReview}>
        {intake}
        <div className="clarte-analysis-grid">
          {files && <ClarteCard>{files}</ClarteCard>}
          {history && <ClarteCard>{history}</ClarteCard>}
        </div>
        {run && (
          <ClarteCard>
            <div className="clarte-analysis-toolbar">
              <h3>{t('analysis')}</h3>
              <ClarteButton
                variant="primary"
                onClick={() => showVerification(true)}
                disabled={held}
              >
                <ListChecks aria-hidden="true" />
                {t('verify')}
              </ClarteButton>
            </div>
            {run}
            {imports}
          </ClarteCard>
        )}
      </div>
      {showReview && review}
    </section>
  );
}
