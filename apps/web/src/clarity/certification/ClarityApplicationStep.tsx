import { Download, Sparkles } from 'lucide-react';
import { useEffect, useState, type RefObject } from 'react';
import { useCertificationCopy } from '../../certification/certification.copy';
import {
  documentRoleLabel,
  useAttachmentReference,
} from '../../certification/CertificationDocumentViews';
import { useDraftPreparationCopy } from '../../certification/draft-preparation.copy';
import type { CertificationCaseView } from '../../certification/certification-command';
import { TimelineView } from '../../certification/CertificationViews';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import type { CertificationRegistry } from '../../certification/use-certification-registry';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { useClarityCertificationCopy } from './clarity-certification.copy';

export function ClarityApplicationStep({
  registry,
  view,
  busy,
}: {
  registry: CertificationRegistry;
  view: CertificationCaseView;
  busy: boolean;
}) {
  const copy = useClarityCertificationCopy();
  const { copy: certificationCopy } = registry;
  const { formatDate } = useInterfaceLocale();
  const reference = useAttachmentReference();
  const download = registry.documents.registerDownload(view, busy);
  const attachments = view.register.items.filter(
    ({ role }) => role === 'questionnaire' || role === 'iso22000_annex',
  );
  const entries = view.timeline.entries.filter(
    ({ step }) => step === 'application',
  );
  return (
    <>
      {registry.intake.render(busy, 'application')}
      <ClarityCard title={copy('applicationDocuments')}>
        {attachments.length === 0 ? (
          <p>{copy('applicationDocumentsEmpty')}</p>
        ) : (
          <ul className="certification-documents">
            {attachments.map((item) => (
              <li
                key={item.id}
                className="clarity-certification-application-document"
              >
                <div>
                  <strong>{reference(item)}</strong>
                  <small>
                    {certificationCopy(documentRoleLabel(item.role))} {'\u00b7'}{' '}
                    <time dateTime={item.attachedAt}>
                      {formatDate(item.attachedAt)}
                    </time>
                  </small>
                </div>
                {download && (
                  <ClarityButton
                    size="small"
                    variant="quiet"
                    disabled={
                      download.disabled || download.pendingId !== undefined
                    }
                    aria-label={formatMessage(
                      certificationCopy('documentDownload'),
                      {
                        title: item.sourceTitle,
                        version: item.versionNumber,
                      },
                    )}
                    onClick={() => download.onDownload(item)}
                  >
                    <Download aria-hidden="true" />
                  </ClarityButton>
                )}
              </li>
            ))}
          </ul>
        )}
        {registry.documents.downloadFeedback()}
      </ClarityCard>
      <ClarityCard title={copy('applicationHistory')}>
        <TimelineView
          timeline={{ ...view.timeline, entries }}
          findings={[]}
          certificate={null}
          register={view.register}
          people={registry.team.knownPeople(view)}
        />
      </ClarityCard>
    </>
  );
}

/** Opens the existing controls, so the intake owner keeps the draft and its checks. */
export function ApplicationPrefillShortcut({
  body,
  busy,
}: {
  body: RefObject<HTMLDivElement | null>;
  busy: boolean;
}) {
  const copy = useClarityCertificationCopy();
  const certification = useCertificationCopy();
  const preparation = useDraftPreparationCopy();
  const [openingDraft, setOpeningDraft] = useState(false);
  const draftLabel = certification('correctApplication');
  const preparationLabel = preparation('open');

  useEffect(() => {
    if (!openingDraft) return;
    setOpeningDraft(false);
    // The correction draft registers its request owner during layout effects.
    const section = body.current?.firstElementChild;
    if (section) openPreparation(section, preparationLabel);
  }, [body, openingDraft, preparationLabel]);

  return (
    <ClarityButton
      size="small"
      disabled={busy}
      onClick={() => {
        const section = body.current?.firstElementChild;
        if (!section) return;
        const correction = findAction(section, draftLabel);
        if (correction) {
          correction.click();
          setOpeningDraft(true);
        } else {
          openPreparation(section, preparationLabel);
        }
      }}
    >
      <Sparkles aria-hidden="true" />
      {copy('prefillDraft')}
    </ClarityButton>
  );
}

function openPreparation(section: Element, label: string) {
  const control = findAction(section, label);
  if (control) {
    control.focus();
    control.click();
    return;
  }
  const panel = [...section.querySelectorAll('fieldset')].find(
    (field) => field.querySelector('legend')?.textContent === label,
  );
  panel?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
}

function findAction(section: Element, label: string) {
  return [
    ...section.querySelectorAll<HTMLButtonElement>(
      ':scope > button:not(:disabled)',
    ),
  ].find((button) => button.textContent === label);
}
