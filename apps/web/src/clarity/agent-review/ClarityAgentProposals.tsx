import { Bot, FileArchive, FileDown, FileText, RefreshCw } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  conflictCode,
  conflictFailures,
  type ApiResult,
} from '../../api/authenticated-api-client';
import { grantOf } from '../../access/company-grants';
import { documentFamilyCaptureKey } from '../../documents/document-family-access';
import { useScopedOperation } from '../../api/use-scoped-operation';
import {
  useInterfaceLocale,
  type InterfaceLocale,
} from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge, type ClarityTone } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityConfirmDialog } from '../components/ClarityConfirmDialog';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import {
  useAgentReviewCopy,
  type AgentReviewMessageKey,
} from './agent-review.copy';
import {
  familyLabel,
  fieldLabel,
  nativeStepLabel,
  nativeStepTone,
  validationActLabel,
} from './agent-review-labels';
import {
  applyReceipt,
  caseDrafts,
  reviewReceipt,
  type CaseDrafts,
  type Citation,
  type Draft,
} from './agent-review-response';
import { AgentProposalField, type FieldDecision } from './AgentProposalField';
import { UnreadableItem } from './ClarityAgentUnreadable';
import { focusFellToPage } from './outcome-focus';
import {
  useAgentReviewCommand,
  type CommandFeedback,
} from './use-agent-review-command';
import {
  useAgentReviewTransport,
  type AgentReviewAccess,
} from './use-agent-review-transport';
import './agent-review.css';

type View =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'ready'; value: CaseDrafts }>
  | Readonly<{ status: 'denied' | 'error' }>;

/** One write as sent, kept whole so a retry repeats it exactly. */
type Command = Readonly<
  ({ kind: 'review'; fieldKey: string } | { kind: 'apply' }) & {
    draftId: string;
    path: string;
    body: string;
    key: string;
  }
>;

/** What the server answered a write, kept with the draft it was about. */
type Settled =
  | Readonly<{
      status: 'done';
      draftId: string;
      kind: Command['kind'];
      message: string;
    }>
  | Readonly<{
      status: 'refused';
      draftId: string;
      kind: Command['kind'];
      message: string;
      /** Each reason the refusal names, one complete sentence each. */
      details: readonly string[];
    }>;

type Feedback = CommandFeedback<Command, Settled>;

/** Why Apply is unavailable for a draft, or null when it may be sent. */
export function applyBlock(
  draft: Draft,
): 'applyClosed' | 'applyStale' | 'applyNothing' | null {
  if (draft.status !== 'in_review') return 'applyClosed';
  if (draft.caseRevision !== draft.currentCaseRevision) return 'applyStale';
  const decided = draft.fields.filter((field) => {
    const last = field.reviews.at(-1);
    return (
      field.evidence === 'cited' &&
      (last?.decision === 'accept' || last?.decision === 'correct')
    );
  });
  return decided.length === 0 ? 'applyNothing' : null;
}

/** The review export's languages: one per interface locale. */
const EXPORT_LANGUAGE = {
  en: 'en',
  fr: 'fr',
  ro: 'ro',
  ru: 'ru',
} as const satisfies Record<InterfaceLocale, 'en' | 'fr' | 'ro' | 'ru'>;

const EXPORT_FORMAT = {
  pdf: { contentType: 'application/pdf', query: '', failure: 'exportFailed' },
  zip: {
    contentType: 'application/zip',
    query: '&format=zip',
    failure: 'exportPackFailed',
  },
  docx: {
    contentType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    query: '&format=docx',
    failure: 'exportWordFailed',
  },
} as const;
type ExportFormat = keyof typeof EXPORT_FORMAT;

const MAXIMUM_PACK_BYTES = 21 * 1024 * 1024;

/** The server sends a bounded ZIP with no archive comment. */
async function hasZipEnvelope(blob: Blob): Promise<boolean> {
  if (blob.size < 26 || blob.size > MAXIMUM_PACK_BYTES) return false;
  const start = new DataView(await blob.slice(0, 4).arrayBuffer());
  const end = new DataView(await blob.slice(-22).arrayBuffer());
  return start.getUint32(0) === 0x504b0304 && end.getUint32(0) === 0x504b0506;
}

/**
 * Agent proposals of one Certification Case (agent audit assistance §9): each
 * draft per family with its fields against the current native values, their
 * evidence, validation codes and rule versions, the reviewer's Accept, Reject
 * and Correct, and Apply through the native command. The server decides every
 * authority and every refusal; this register shows them plainly. The native
 * step forms stay where they are.
 */
export function ClarityAgentProposals({
  access,
  caseId,
  busy,
  onApplied,
  onOpenNativeForm,
}: Readonly<{
  access: AgentReviewAccess;
  caseId: string;
  busy: boolean;
  /** Called after a confirmed Apply, so the Case page rereads its steps. */
  onApplied: () => void;
  /** Opens the Case step holding the native form of a family. */
  /** Opens the native form of a proposal, its reviewed values kept in view. */
  onOpenNativeForm: (family: Draft['family'], draftId: string) => void;
}>) {
  const t = useAgentReviewCopy();
  const { formatDateTime, locale } = useInterfaceLocale();
  const transport = useAgentReviewTransport(access);
  const owner = `${transport.scope}:${caseId}`;
  const reads = useScopedOperation(`${owner}:read`);
  const downloads = useScopedOperation(`${owner}:download`);
  const wordDownloads = useScopedOperation(`${owner}:word-download`);
  // Source grants may change independently of the certification grants.
  const company = access.actor.activeCompany;
  const packDownloads = useScopedOperation(
    JSON.stringify([
      owner,
      'pack-download',
      access.actor.workspacePermissions.includes('client.manage'),
      grantOf(company, 'company_director_client_access'),
      grantOf(company, 'company_document_registrar'),
      grantOf(company, 'company_document_content_reader'),
      documentFamilyCaptureKey(company, 'received-audit-source'),
      documentFamilyCaptureKey(company, 'mission-deliverable'),
      documentFamilyCaptureKey(company, 'received-contract'),
    ]),
  );
  const [view, setView] = useState<View>({ status: 'loading' });
  const [chosen, setChosen] = useState<string>();
  const [confirming, setConfirming] = useState<string>();
  const [originalFailed, setOriginalFailed] = useState(false);
  const [exportFailed, setExportFailed] = useState<{
    draftId: string;
    format: ExportFormat;
  }>();
  const [exportRefusals, setExportRefusals] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Decisions the server confirmed, per draft field: an open form closes on them.
  const [saved, setSaved] = useState<ReadonlyMap<string, number>>(new Map());
  const { feedback, send, reset } = useAgentReviewCommand<Command, Settled>({
    transport,
    operation: `${owner}:write`,
    settle,
    onSettled: (command, result, next) => {
      if (next.status === 'done' && command.kind === 'review') {
        const field = savedKey(command.draftId, command.fieldKey);
        setSaved((counts) =>
          new Map(counts).set(field, (counts.get(field) ?? 0) + 1),
        );
      }
      if (result.status === 'ok' && command.kind === 'apply') onApplied();
      if (
        result.status === 'ok' ||
        result.status === 'conflict' ||
        result.status === 'notFound'
      )
        void load();
    },
  });

  async function load(reason: 'automatic' | 'reload' = 'automatic') {
    const signal = reads.begin();
    if (!signal) return;
    setView((current) =>
      current.status === 'ready' ? current : { status: 'loading' },
    );
    try {
      const result = await transport.read(
        signal,
        `/audit-assistance/cases/${encodeURIComponent(caseId)}/drafts`,
      );
      if (signal.aborted) return;
      if (result.status === 'ok') {
        setView({ status: 'ready', value: caseDrafts(result.value) });
        // A refusal triggers an automatic read. Only an explicit reload
        // lets the new list advertise the refused format again.
        if (reason === 'reload') {
          setExportRefusals(new Set());
          setExportFailed((current) =>
            current === exportFailed ? undefined : current,
          );
        }
      } else
        setView({
          status:
            result.status === 'forbidden' ||
            result.status === 'notFound' ||
            result.status === 'unauthorized'
              ? 'denied'
              : 'error',
        });
    } catch {
      if (!signal.aborted) setView({ status: 'error' });
    }
  }

  // Each access scope and Case reads the drafts once; its operation retires the last.
  useEffect(() => {
    reset();
    void load();
  }, [owner]);

  function settle(
    command: Command,
    result: ApiResult<unknown>,
  ): Settled | 'uncertain' {
    const { draftId, kind } = command;
    const refused = (
      key: AgentReviewMessageKey,
      details: readonly string[] = [],
    ): Settled => ({
      status: 'refused',
      draftId,
      kind,
      message: t(key),
      details,
    });
    try {
      switch (result.status) {
        case 'ok':
          if (command.kind === 'review') {
            reviewReceipt(result.value);
            return { status: 'done', draftId, kind, message: t('recorded') };
          }
          return {
            status: 'done',
            draftId,
            kind,
            message: `${formatMessage(t('applied'), {
              revision: applyReceipt(result.value).appliedCaseRevision,
            })} ${t('appliedNotValidated')}`,
          };
        case 'conflict':
          return conflictFeedback(command, result, refused);
        case 'validation':
          return refused(validationKey(result.code));
        case 'unauthorized':
        case 'forbidden':
        case 'notFound':
          return refused('refusedAccess');
        case 'error':
          return 'uncertain';
      }
    } catch {
      return 'uncertain';
    }
    return refused('writeFailed');
  }

  function conflictFeedback(
    command: Command,
    result: ApiResult<unknown>,
    refused: (
      key: AgentReviewMessageKey,
      details?: readonly string[],
    ) => Settled,
  ): Settled {
    switch (conflictCode(result)) {
      case 'stale_draft':
        return refused('staleDraft');
      case 'draft_closed':
        return refused('draftClosed');
      case 'stale_case':
        return refused('applyRefusedStale');
      case 'nothing_to_apply':
        return refused('applyRefusedNothing');
      case 'first_record_needed':
        return refused('applyRefusedFirstRecord');
      case 'native_refused':
        // The native command's own message is English: its code says why.
        return refused(
          'applyRefusedNative',
          nativeRefusalKeys(conflictFailures(result)).map((key) => t(key)),
        );
      case 'evidence_changed':
        return refused(
          'applyRefusedEvidence',
          evidenceFailures(conflictFailures(result)).map((failure) =>
            formatMessage(t(failure.key), {
              field: labelOf(command.draftId, failure.fieldKey),
            }),
          ),
        );
      default:
        return command.kind === 'apply'
          ? refused('applyRefusedStale')
          : refused('staleDraft');
    }
  }

  /** A field's label as the draft shown names it, or its key. */
  function labelOf(draftId: string, fieldKey: string): string {
    const shown =
      view.status === 'ready'
        ? view.value.drafts.find(
            (entry) => entry.readable && entry.draft.draftId === draftId,
          )
        : undefined;
    const field =
      shown?.readable === true
        ? shown.draft.fields.find((entry) => entry.key === fieldKey)
        : undefined;
    return fieldLabel(t, field?.labelKey ?? fieldKey);
  }

  function decide(draft: Draft, fieldKey: string, decision: FieldDecision) {
    void send({
      kind: 'review',
      fieldKey,
      draftId: draft.draftId,
      path: `/audit-assistance/drafts/${encodeURIComponent(draft.draftId)}/reviews`,
      body: JSON.stringify(reviewBody(draft.revision, fieldKey, decision)),
      key: crypto.randomUUID(),
    });
  }

  function apply(draft: Draft) {
    setConfirming(undefined);
    void send({
      kind: 'apply',
      draftId: draft.draftId,
      path: `/audit-assistance/drafts/${encodeURIComponent(draft.draftId)}/apply`,
      body: JSON.stringify({ expectedRevision: draft.revision }),
      key: crypto.randomUUID(),
    });
  }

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

  /** The draft as the non-official review export, in the interface language. */
  async function exportDraft(draft: Draft, format: ExportFormat) {
    const { draftId, revision } = draft;
    const signal = { pdf: downloads, docx: wordDownloads, zip: packDownloads }[
      format
    ].begin();
    if (!signal) return;
    setExportFailed(undefined);
    const { contentType, query } = EXPORT_FORMAT[format];
    const expected = format === 'zip' ? `&expectedRevision=${revision}` : '';
    try {
      const result = await transport.download(
        signal,
        `/audit-assistance/drafts/${encodeURIComponent(draftId)}/export?language=${EXPORT_LANGUAGE[locale]}${query}${expected}`,
        format === 'zip' ? { maximumBytes: MAXIMUM_PACK_BYTES } : undefined,
      );
      if (signal.aborted) return;
      if (
        result.status !== 'ok' ||
        result.value.type.split(';')[0] !== contentType ||
        // An empty body is no export, whatever its type says.
        result.value.size === 0 ||
        (format === 'zip' && !(await hasZipEnvelope(result.value)))
      ) {
        if (signal.aborted) return;
        const unavailable =
          format !== 'pdf' &&
          (result.status === 'forbidden' ||
            result.status === 'notFound' ||
            result.status === 'unauthorized');
        setExportFailed({ draftId, format });
        if (unavailable) {
          setExportRefusals((current) =>
            new Set(current).add(`${format}:${draftId}`),
          );
          void load();
        }
        return;
      }
      if (signal.aborted) return;
      const url = URL.createObjectURL(result.value);
      const link = document.createElement('a');
      link.href = url;
      // The server's name for the export of this draft.
      link.download = `agent-proposal-${draftId.slice(0, 8)}.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      if (!signal.aborted) setExportFailed({ draftId, format });
    }
  }

  if (view.status === 'loading')
    return <ClarityLoadingState label={t('loading')} />;
  if (view.status !== 'ready')
    return (
      <ClarityErrorState
        title={t(view.status === 'denied' ? 'denied' : 'loadFailed')}
        action={
          view.status === 'error' ? (
            <ClarityButton size="small" onClick={() => void load('reload')}>
              {t('retry')}
            </ClarityButton>
          ) : undefined
        }
      />
    );
  const entries = view.value.drafts;
  const drafts = entries.flatMap((entry) =>
    entry.readable ? [entry.draft] : [],
  );
  // Apply reloads the Case and mounts this register again: the draft whose
  // apply made the current Case revision stays in view, with its outcome.
  const selected =
    drafts.find((draft) => draft.draftId === chosen) ??
    drafts.find(
      (draft) =>
        draft.status === 'applied' &&
        draft.applied.caseRevision === draft.currentCaseRevision,
    ) ??
    drafts.find((draft) => draft.status === 'in_review') ??
    drafts[0];
  const sending = feedback.status === 'sending';
  const confirmed = drafts.find((draft) => draft.draftId === confirming);

  return (
    <section className="clarity-agent-review" aria-label={t('registerTitle')}>
      <div className="clarity-agent-intro">
        <p>{t('intro')}</p>
        <p className="clarity-agent-note">{t('manualPath')}</p>
        <ClarityButton
          size="small"
          variant="quiet"
          disabled={busy || sending}
          onClick={() => void load('reload')}
        >
          <RefreshCw aria-hidden="true" />
          {t('reload')}
        </ClarityButton>
      </div>
      {entries.length === 0 ? (
        <ClarityEmptyState title={t('empty')} />
      ) : (
        <div className="clarity-agent-layout">
          <ul className="clarity-agent-drafts" aria-label={t('draftsList')}>
            {entries.map((entry, index) => {
              if (!entry.readable)
                return (
                  <UnreadableItem
                    key={`unreadable:${entry.draftId ?? index}`}
                    message={
                      entry.draftId === null
                        ? t('draftUnreadableUnnamed')
                        : formatMessage(t('draftUnreadable'), {
                            id: entry.draftId,
                          })
                    }
                  />
                );
              const { draft } = entry;
              return (
                <li key={draft.draftId}>
                  <button
                    type="button"
                    aria-current={
                      draft.draftId === selected.draftId ? 'true' : undefined
                    }
                    onClick={() => setChosen(draft.draftId)}
                  >
                    <Bot aria-hidden="true" />
                    <span>
                      <b>{familyLabel(t, draft.family)}</b>
                      <small>
                        {formatMessage(t('submitted'), {
                          date: formatDateTime(draft.createdAt),
                        })}
                      </small>
                    </span>
                    <ClarityBadge tone={statusTone(draft)}>
                      {statusLabel(t, draft)}
                    </ClarityBadge>
                  </button>
                </li>
              );
            })}
          </ul>
          {selected && (
            <DraftDetail
              key={selected.draftId}
              draft={selected}
              disabled={busy || sending}
              saved={(fieldKey) =>
                saved.get(savedKey(selected.draftId, fieldKey)) ?? 0
              }
              feedback={feedback}
              originalFailed={originalFailed}
              exportFailed={
                exportFailed?.draftId === selected.draftId
                  ? exportFailed.format
                  : undefined
              }
              wordExportAvailable={
                selected.wordReviewExportAvailable &&
                !exportRefusals.has(`docx:${selected.draftId}`)
              }
              packAvailable={
                selected.reviewPackAvailable &&
                !exportRefusals.has(`zip:${selected.draftId}`)
              }
              onExport={(format) => void exportDraft(selected, format)}
              onDecide={(fieldKey, decision) =>
                decide(selected, fieldKey, decision)
              }
              onApply={() => setConfirming(selected.draftId)}
              onOpenNativeForm={() =>
                onOpenNativeForm(selected.family, selected.draftId)
              }
              onRetry={(command) => void send(command)}
              onOpenOriginal={(original) => void openOriginal(original)}
            />
          )}
        </div>
      )}
      {confirmed && (
        <ClarityConfirmDialog
          title={formatMessage(t('applyConfirmTitle'), {
            family: familyLabel(t, confirmed.family),
          })}
          description={formatMessage(t('applyConfirmBody'), {
            count: confirmed.fields.filter((field) => {
              const decision = field.reviews.at(-1)?.decision;
              return (
                field.evidence === 'cited' &&
                (decision === 'accept' || decision === 'correct')
              );
            }).length,
            revision: confirmed.caseRevision,
          })}
          confirmLabel={t('applyConfirm')}
          cancelLabel={t('cancel')}
          busy={sending}
          onConfirm={() => apply(confirmed)}
          onCancel={() => setConfirming(undefined)}
        />
      )}
    </section>
  );
}

function DraftDetail({
  draft,
  disabled,
  saved,
  feedback,
  originalFailed,
  exportFailed,
  wordExportAvailable,
  packAvailable,
  onExport,
  onDecide,
  onApply,
  onOpenNativeForm,
  onRetry,
  onOpenOriginal,
}: Readonly<{
  draft: Draft;
  disabled: boolean;
  /** How many decisions on a field the server confirmed while shown. */
  saved: (fieldKey: string) => number;
  feedback: Feedback;
  originalFailed: boolean;
  exportFailed: ExportFormat | undefined;
  wordExportAvailable: boolean;
  packAvailable: boolean;
  onExport: (format: ExportFormat) => void;
  onDecide: (fieldKey: string, decision: FieldDecision) => void;
  onApply: () => void;
  onOpenNativeForm: () => void;
  onRetry: (command: Command) => void;
  onOpenOriginal: (original: NonNullable<Citation['original']>) => void;
}>) {
  const t = useAgentReviewCopy();
  const { formatDateTime } = useInterfaceLocale();
  const heading = useId();
  const applyHelp = useId();
  const cited = draft.fields.filter((field) => field.evidence === 'cited');
  const done = cited.filter((field) => field.reviews.length > 0).length;
  const block = applyBlock(draft);
  const stale =
    draft.status === 'in_review' &&
    draft.caseRevision !== draft.currentCaseRevision;
  const reviewable = draft.status === 'in_review';
  const own =
    (feedback.status === 'sending' || feedback.status === 'uncertain'
      ? feedback.command.draftId
      : feedback.status === 'idle'
        ? undefined
        : feedback.draftId) === draft.draftId;
  const ownApply =
    own &&
    (feedback.status === 'sending' || feedback.status === 'uncertain'
      ? feedback.command.kind
      : feedback.status === 'idle'
        ? undefined
        : feedback.kind) === 'apply';
  // An Apply outcome stays next to Apply, where the reviewer acted, rather
  // than at the head of a long draft scrolled out of view.
  const atApply = ownApply && draft.status === 'in_review';
  // Apply reloads the Case, which mounts this register again on the draft it
  // applied: that draft states its outcome in its applied notice.
  const justApplied =
    draft.status === 'applied' &&
    draft.applied.caseRevision === draft.currentCaseRevision;
  const outcome = useRef<HTMLDivElement>(null);
  const appliedNotice = useRef<HTMLParagraphElement>(null);
  const downloadOutcome = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (exportFailed && exportFailed !== 'pdf' && focusFellToPage())
      downloadOutcome.current?.focus();
  }, [exportFailed]);
  // The confirmation closes while the write disables Apply, and the reload
  // after Apply remounts the register: focus would fall back to the page. It
  // lands on the outcome of Apply instead.
  useEffect(() => {
    if (!focusFellToPage()) return;
    if (ownApply) outcome.current?.focus();
    else if (justApplied) appliedNotice.current?.focus();
  }, [feedback, draft]);
  const outcomeLine = own ? (
    <div ref={outcome} tabIndex={-1} className="clarity-agent-outcome">
      <FeedbackLine feedback={feedback} onRetry={onRetry} />
    </div>
  ) : null;
  return (
    <article className="clarity-agent-draft" aria-labelledby={heading}>
      <header className="clarity-agent-draft-head">
        <div>
          <h5 id={heading}>
            {formatMessage(t('draftTitle'), {
              family: familyLabel(t, draft.family),
              model: draft.modelVersion,
            })}
          </h5>
          <p className="clarity-agent-meta">
            <ClarityBadge tone={statusTone(draft)}>
              {statusLabel(t, draft)}
            </ClarityBadge>
            <span>
              {formatMessage(t('submitted'), {
                date: formatDateTime(draft.createdAt),
              })}
            </span>
            <span>
              {formatMessage(t('declared'), {
                client: draft.declaredClient ?? t('notDeclared'),
                model: draft.declaredModel ?? t('notDeclared'),
              })}
            </span>
            <span>
              {formatMessage(t('draftRevision'), { revision: draft.revision })}
            </span>
            <span>
              {formatMessage(t('boundRevision'), {
                revision: draft.caseRevision,
              })}
            </span>
            <span>
              {formatMessage(t('ruleSet'), {
                fingerprint: draft.ruleSetFingerprint.slice(0, 12),
              })}
            </span>
          </p>
        </div>
        <label className="clarity-agent-progress">
          {formatMessage(t('progress'), { done, total: cited.length })}
          <progress value={done} max={Math.max(cited.length, 1)} />
        </label>
        <div className="clarity-agent-draft-exports">
          <ClarityButton
            size="small"
            variant="quiet"
            onClick={() => onExport('pdf')}
          >
            <FileDown aria-hidden="true" />
            {t('exportDraft')}
          </ClarityButton>
          {wordExportAvailable && (
            <ClarityButton
              size="small"
              variant="quiet"
              onClick={() => onExport('docx')}
            >
              <FileText aria-hidden="true" />
              {t('exportWordDraft')}
            </ClarityButton>
          )}
          {packAvailable && (
            <ClarityButton
              size="small"
              variant="secondary"
              disabled={disabled}
              onClick={() => onExport('zip')}
            >
              <FileArchive aria-hidden="true" />
              {t('exportPack')}
            </ClarityButton>
          )}
        </div>
      </header>
      {exportFailed && (
        <p
          ref={exportFailed !== 'pdf' ? downloadOutcome : undefined}
          tabIndex={exportFailed !== 'pdf' ? -1 : undefined}
          role="alert"
        >
          {t(EXPORT_FORMAT[exportFailed].failure)}
        </p>
      )}
      {stale && (
        <p className="clarity-agent-warning" role="note">
          {formatMessage(t('staleNotice'), {
            bound: draft.caseRevision,
            current: draft.currentCaseRevision,
          })}
        </p>
      )}
      <p className="clarity-agent-native-step">
        <span className="clarity-agent-subtitle">{t('nativeStepTitle')}</span>
        <ClarityBadge tone={nativeStepTone(draft.nativeStep)}>
          {nativeStepLabel(t, draft.nativeStep)}
        </ClarityBadge>
        <span>{validationActLabel(t, draft.nativeStep)}</span>
      </p>
      {draft.status === 'applied' && (
        <p
          ref={appliedNotice}
          tabIndex={-1}
          className="clarity-agent-note clarity-agent-outcome"
          role="note"
        >
          {formatMessage(t('appliedNotice'), {
            date: formatDateTime(draft.applied.at),
            name: draft.applied.by.displayName,
            revision: draft.applied.caseRevision,
          })}{' '}
          {t('appliedNotValidated')}
        </p>
      )}
      {!atApply && outcomeLine}
      {originalFailed && <p role="alert">{t('originalFailed')}</p>}
      <div className="clarity-agent-fields">
        {draft.fields.map((field) => (
          <AgentProposalField
            key={field.key}
            field={field}
            reviewable={reviewable}
            disabled={disabled}
            saved={saved(field.key)}
            onDecide={(decision) => onDecide(field.key, decision)}
            onOpenOriginal={onOpenOriginal}
          />
        ))}
      </div>
      {atApply && outcomeLine}
      {draft.status === 'in_review' &&
        (draft.nativeStep.state === 'not_recorded' ? (
          // Apply never writes the human-only fields a first record needs.
          <footer className="clarity-agent-apply">
            <p id={applyHelp}>{t('firstRecordNeeded')}</p>
            <ClarityButton
              variant="secondary"
              disabled={disabled}
              aria-describedby={applyHelp}
              onClick={onOpenNativeForm}
            >
              {formatMessage(t('openNativeForm'), {
                family: familyLabel(t, draft.family),
              })}
            </ClarityButton>
          </footer>
        ) : (
          <footer className="clarity-agent-apply">
            <p id={applyHelp}>{block === null ? t('applyHelp') : t(block)}</p>
            <ClarityButton
              variant="primary"
              disabled={disabled || block !== null}
              aria-describedby={applyHelp}
              onClick={onApply}
            >
              {t('apply')}
            </ClarityButton>
          </footer>
        ))}
    </article>
  );
}

function FeedbackLine({
  feedback,
  onRetry,
}: Readonly<{ feedback: Feedback; onRetry: (command: Command) => void }>) {
  const t = useAgentReviewCopy();
  switch (feedback.status) {
    case 'idle':
      return null;
    case 'sending':
      return (
        <p role="status">
          {t(feedback.command.kind === 'apply' ? 'applying' : 'recording')}
        </p>
      );
    case 'done':
      return (
        <p role="status" className="clarity-agent-success">
          {feedback.message}
        </p>
      );
    case 'refused':
      return (
        <div role="alert" className="clarity-agent-alert">
          <p>{feedback.message}</p>
          {feedback.details.length > 0 && (
            <ul>
              {feedback.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      );
    case 'uncertain':
      return (
        <div role="alert" className="clarity-agent-alert">
          <p>{t('writeUncertain')}</p>
          <ClarityButton size="small" onClick={() => onRetry(feedback.command)}>
            {t('retryWrite')}
          </ClarityButton>
        </div>
      );
  }
  return unexpectedFeedback(feedback);
}

function statusTone(draft: Draft): ClarityTone {
  switch (draft.status) {
    case 'in_review':
      return draft.caseRevision === draft.currentCaseRevision
        ? 'info'
        : 'warning';
    case 'applied':
      return 'success';
    case 'superseded':
      return 'neutral';
  }
  return unexpectedStatus(draft);
}

function statusLabel(
  t: (key: AgentReviewMessageKey) => string,
  draft: Draft,
): string {
  switch (draft.status) {
    case 'in_review':
      return t('statusInReview');
    case 'applied':
      return t('statusApplied');
    case 'superseded':
      return t('statusSuperseded');
  }
  return unexpectedStatus(draft);
}

/** The review command exactly as the contract states it: no empty optional member. */
function reviewBody(
  expectedRevision: number,
  fieldKey: string,
  decision: FieldDecision,
): Record<string, string | number> {
  switch (decision.decision) {
    case 'accept':
      return {
        expectedRevision,
        fieldKey,
        decision: 'accept',
        scope: 'case_exception',
      };
    case 'reject':
      return {
        expectedRevision,
        fieldKey,
        decision: 'reject',
        reasonCode: decision.reasonCode,
        scope: decision.scope,
        ...(decision.note === null ? {} : { note: decision.note }),
      };
    case 'correct':
      return {
        expectedRevision,
        fieldKey,
        decision: 'correct',
        replacementValue: decision.replacementValue,
        reasonCode: decision.reasonCode,
        scope: decision.scope,
        ...(decision.note === null ? {} : { note: decision.note }),
      };
  }
  return unexpectedDecision(decision);
}

function unexpectedDecision(value: never): never {
  throw new Error(`Unexpected agent review decision: ${String(value)}`);
}

function validationKey(code: string | undefined): AgentReviewMessageKey {
  switch (code) {
    case 'reason_required':
      return 'reasonRequired';
    case 'replacement_required':
      return 'replacementRequired';
    case 'not_acceptable':
      return 'notAcceptable';
    case 'field_not_reviewable':
      return 'fieldNotReviewable';
    case 'invalid_value':
      return 'replacementInvalid';
    case 'invalid_review':
      return 'refusedReviewText';
    case 'invalid_idempotency_key':
      return 'requestUnidentified';
    default:
      return 'invalidReview';
  }
}

function savedKey(draftId: string, fieldKey: string): string {
  return `${draftId}/${fieldKey}`;
}

/** The `code` of each forwarded failure; anything else is no code. */
function failureCodes(
  failures: unknown,
): readonly Readonly<{ code: string | null; fieldKey: string | null }>[] {
  if (!Array.isArray(failures)) return [];
  return failures.slice(0, 100).map((failure: unknown) => {
    if (!failure || typeof failure !== 'object')
      return { code: null, fieldKey: null };
    const code: unknown = Reflect.get(failure, 'code');
    const fieldKey: unknown = Reflect.get(failure, 'fieldKey');
    return {
      code: typeof code === 'string' ? code : null,
      fieldKey:
        typeof fieldKey === 'string' && fieldKey.trim()
          ? fieldKey.slice(0, 100)
          : null,
    };
  });
}

/**
 * Why the native form refused, in the reviewer's language: one sentence per
 * known code of the native command, and one generic sentence otherwise. Its
 * own message is never shown, since it is written in English.
 */
function nativeRefusalKeys(failures: unknown): AgentReviewMessageKey[] {
  const keys = failureCodes(failures).map(({ code }): AgentReviewMessageKey => {
    switch (code) {
      case 'INVALID_CERTIFICATION_INPUT':
        return 'nativeRefusal_invalid_input';
      case 'CERTIFICATION_STAGE_DEVIATION_NOTE':
        return 'nativeRefusal_deviation_note';
      case 'native_forbidden':
        return 'nativeRefusal_forbidden';
      default:
        return 'nativeRefusal_unknown';
    }
  });
  return keys.length === 0 ? ['nativeRefusal_unknown'] : [...new Set(keys)];
}

/** Each field whose evidence changed, with the sentence that says how. */
function evidenceFailures(failures: unknown): readonly Readonly<{
  fieldKey: string;
  key: AgentReviewMessageKey;
}>[] {
  return failureCodes(failures).flatMap(({ code, fieldKey }) =>
    fieldKey === null
      ? []
      : [
          {
            fieldKey,
            key:
              code === 'citation_not_found'
                ? 'evidenceChanged_citation_not_found'
                : code === 'generated_source'
                  ? 'evidenceChanged_generated_source'
                  : 'evidenceChanged_unknown',
          },
        ],
  );
}

function unexpectedFeedback(value: never): never {
  throw new Error(`Unexpected agent review feedback: ${String(value)}`);
}

function unexpectedStatus(value: never): never {
  throw new Error(`Unexpected agent draft status: ${String(value)}`);
}
