import { X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useScopedOperation } from '../../api/use-scoped-operation';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityLoadingState } from '../components/ClarityState';
import { useAgentReviewCopy } from './agent-review.copy';
import { decisionLabel, familyLabel, fieldLabel } from './agent-review-labels';
import {
  draftPrefill,
  type Citation,
  type DraftPrefill,
  type PrefillField,
} from './agent-review-response';
import { CitationPassage } from './AgentProposalField';
import {
  useAgentReviewTransport,
  type AgentReviewAccess,
} from './use-agent-review-transport';
import './agent-review.css';

type View =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'failed' }>
  | Readonly<{ status: 'ready'; prefill: DraftPrefill }>;

/**
 * The reviewed values of one agent proposal beside its native form, read-only
 * with their evidence, so a person makes the form's first record without
 * retyping them. Filling puts the values in the form only: the person still
 * checks, completes and saves it, and nothing here records anything.
 */
export function ClarityAgentPrefill({
  access,
  draftId,
  onFill,
  onClose,
}: Readonly<{
  access: AgentReviewAccess;
  draftId: string;
  /** Puts the values in the native form; absent where it cannot take them. */
  onFill?: (fields: readonly PrefillField[]) => void;
  onClose: () => void;
}>) {
  const t = useAgentReviewCopy();
  const { formatDateTime } = useInterfaceLocale();
  const transport = useAgentReviewTransport(access);
  const owner = `${transport.scope}:prefill:${draftId}`;
  const reads = useScopedOperation(`${owner}:read`);
  const downloads = useScopedOperation(`${owner}:download`);
  const [view, setView] = useState<View>({ status: 'loading' });
  const [filled, setFilled] = useState(false);
  const [originalFailed, setOriginalFailed] = useState(false);
  const titleId = useId();

  // Each access scope and proposal reads its prefill once.
  useEffect(() => {
    const signal = reads.begin();
    if (!signal) return;
    setView({ status: 'loading' });
    setFilled(false);
    void (async () => {
      try {
        const result = await transport.read(
          signal,
          `/audit-assistance/drafts/${encodeURIComponent(draftId)}/prefill`,
        );
        if (signal.aborted) return;
        setView(
          result.status === 'ok'
            ? { status: 'ready', prefill: draftPrefill(result.value) }
            : { status: 'failed' },
        );
      } catch {
        if (!signal.aborted) setView({ status: 'failed' });
      }
    })();
  }, [owner]);

  async function openOriginal(original: NonNullable<Citation['original']>) {
    const signal = downloads.begin();
    if (!signal) return;
    setOriginalFailed(false);
    try {
      const result = await transport.download(
        signal,
        `/documents/${encodeURIComponent(original.documentId)}/versions/${encodeURIComponent(original.versionId)}/content/${encodeURIComponent(original.representationId)}`,
      );
      if (signal.aborted) return;
      if (result.status !== 'ok') {
        setOriginalFailed(true);
        return;
      }
      const url = URL.createObjectURL(result.value);
      const link = document.createElement('a');
      link.href = url;
      link.download = original.fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      if (!signal.aborted) setOriginalFailed(true);
    }
  }

  return (
    <aside
      className="clarity-card clarity-agent-prefill"
      aria-labelledby={titleId}
    >
      <div className="clarity-card-head">
        <h2 id={titleId}>{t('prefillTitle')}</h2>
        <div className="clarity-card-actions">
          <ClarityButton
            size="small"
            variant="quiet"
            aria-label={t('prefillClose')}
            title={t('prefillClose')}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </ClarityButton>
        </div>
      </div>
      {view.status === 'loading' && (
        <ClarityLoadingState label={t('prefillLoading')} />
      )}
      {view.status === 'failed' && <p role="alert">{t('prefillLoadFailed')}</p>}
      {view.status === 'ready' && (
        <PrefillValues
          prefill={view.prefill}
          filled={filled}
          formatDateTime={formatDateTime}
          onOpenOriginal={(original) => void openOriginal(original)}
          {...(onFill
            ? {
                onFill: () => {
                  onFill(view.prefill.fields);
                  setFilled(true);
                },
              }
            : {})}
        />
      )}
      {originalFailed && <p role="alert">{t('originalFailed')}</p>}
    </aside>
  );
}

function PrefillValues({
  prefill,
  filled,
  formatDateTime,
  onOpenOriginal,
  onFill,
}: Readonly<{
  prefill: DraftPrefill;
  filled: boolean;
  formatDateTime: (value: string) => string;
  onOpenOriginal: (original: NonNullable<Citation['original']>) => void;
  onFill?: () => void;
}>) {
  const t = useAgentReviewCopy();
  const { fields } = prefill;
  return (
    <>
      <p>
        {formatMessage(t('prefillLead'), {
          family: familyLabel(t, prefill.family),
        })}
      </p>
      {prefill.caseRevision !== prefill.currentCaseRevision && (
        <p className="clarity-agent-note" role="note">
          {t('prefillStale')}
        </p>
      )}
      {fields.length === 0 ? (
        <p className="clarity-agent-empty">{t('prefillEmpty')}</p>
      ) : (
        <>
          <dl className="clarity-agent-prefill-values">
            {fields.map((field) => (
              <div key={field.key} className="clarity-agent-prefill-value">
                <dt>{fieldLabel(t, field.key)}</dt>
                <dd>
                  <p className="clarity-agent-prefill-text">{field.value}</p>
                  <p className="clarity-agent-meta">
                    <ClarityBadge
                      tone={field.decision === 'accept' ? 'success' : 'info'}
                    >
                      {decisionLabel(t, field.decision)}
                    </ClarityBadge>
                    <span>{reviewedLine(t, field, formatDateTime)}</span>
                  </p>
                  {field.citations.map((citation, index) => (
                    <CitationPassage
                      key={`${citation.pieceId}/${index}`}
                      citation={citation}
                      onOpenOriginal={onOpenOriginal}
                    />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          {onFill ? (
            <div className="clarity-agent-actions">
              <ClarityButton variant="secondary" onClick={onFill}>
                {t('prefillFill')}
              </ClarityButton>
            </div>
          ) : (
            <p className="clarity-agent-meta">{t('prefillCopyOnly')}</p>
          )}
          {filled && <p role="status">{t('prefillFilled')}</p>}
        </>
      )}
    </>
  );
}

/** Who decided the value and when, with the agent's own proposal if corrected. */
function reviewedLine(
  t: ReturnType<typeof useAgentReviewCopy>,
  field: PrefillField,
  formatDateTime: (value: string) => string,
): string {
  const values = {
    name: field.reviewedBy.displayName,
    date: formatDateTime(field.reviewedAt),
  };
  if (field.decision === 'accept')
    return formatMessage(t('prefillAccepted'), values);
  return field.proposedValue === null
    ? formatMessage(t('prefillCorrectedFromNothing'), values)
    : formatMessage(t('prefillCorrected'), {
        ...values,
        proposed: field.proposedValue,
      });
}
