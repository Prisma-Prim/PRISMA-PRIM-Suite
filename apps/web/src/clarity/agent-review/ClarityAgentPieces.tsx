import { useEffect, useState } from 'react';
import type { ApiResult } from '../../api/authenticated-api-client';
import { useScopedOperation } from '../../api/use-scoped-operation';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { Select } from '../../presentation/Select';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityField } from '../components/ClarityField';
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
  provenanceLabel,
  readingLabel,
  readingTone,
} from './agent-review-labels';
import {
  DECLARED_PROVENANCES,
  casePieces,
  provenanceReceipt,
  type CasePieces,
  type DeclaredProvenance,
  type Piece,
} from './agent-review-response';
import { PieceStandingBadges } from './AgentProposalField';
import {
  reviewDownloadScope,
  useAgentReviewTransport,
  type AgentReviewAccess,
} from './use-agent-review-transport';
import { usePieceLabels } from './use-piece-labels';
import { ClarityCaseAudio } from './ClarityCaseAudio';
import './agent-review.css';

type View =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'ready'; value: CasePieces }>
  | Readonly<{ status: 'denied' | 'error' }>;

/** One declaration as sent, kept whole so a retry repeats it exactly. */
type Command = Readonly<{
  pieceId: string;
  path: string;
  body: string;
  key: string;
}>;

type Feedback =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'sending'; command: Command }>
  | Readonly<{ status: 'done' | 'refused'; pieceId: string; message: string }>
  | Readonly<{ status: 'uncertain'; command: Command }>;

const SHA256 = /^[a-f0-9]{64}$/u;

/**
 * The Case's dossier pieces with what PRISMA knows of them (PRD §6.1):
 * provenance as declared by a person, origin and native approval, and the
 * attributed declaration history. PRISMA never infers an original.
 */
export function ClarityAgentPieces({
  access,
  caseId,
}: Readonly<{ access: AgentReviewAccess; caseId: string }>) {
  const t = useAgentReviewCopy();
  const { formatDateTime } = useInterfaceLocale();
  const transport = useAgentReviewTransport(access);
  const owner = `${transport.scope}:${caseId}:pieces`;
  const reads = useScopedOperation(`${owner}:read`);
  const writes = useScopedOperation(`${owner}:write`);
  const [view, setView] = useState<View>({ status: 'loading' });
  const [feedback, setFeedback] = useState<Feedback>({ status: 'idle' });

  async function load() {
    const signal = reads.begin();
    if (!signal) return;
    setView((current) =>
      current.status === 'ready' ? current : { status: 'loading' },
    );
    try {
      const result = await transport.read(
        signal,
        `/audit-assistance/cases/${encodeURIComponent(caseId)}/pieces`,
      );
      if (signal.aborted) return;
      if (result.status === 'ok')
        setView({ status: 'ready', value: casePieces(result.value) });
      else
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

  // Each access scope and Case reads the pieces once; its operation retires the last.
  useEffect(() => {
    setFeedback({ status: 'idle' });
    void load();
  }, [owner]);

  async function send(command: Command) {
    const signal = writes.begin();
    if (!signal) return;
    setFeedback({ status: 'sending', command });
    let result: ApiResult<unknown>;
    try {
      result = await transport.write(signal, command.path, command);
    } catch {
      if (!signal.aborted) setFeedback({ status: 'uncertain', command });
      return;
    }
    if (signal.aborted) return;
    setFeedback(settle(command, result));
    if (result.status === 'ok' || result.status === 'notFound') void load();
  }

  function settle(command: Command, result: ApiResult<unknown>): Feedback {
    const refused = (key: AgentReviewMessageKey): Feedback => ({
      status: 'refused',
      pieceId: command.pieceId,
      message: t(key),
    });
    switch (result.status) {
      case 'ok':
        try {
          provenanceReceipt(result.value);
          return {
            status: 'done',
            pieceId: command.pieceId,
            message: t('declarationRecorded'),
          };
        } catch {
          return { status: 'uncertain', command };
        }
      case 'validation':
        switch (result.code) {
          case 'piece_not_declarable':
            return refused('pieceNotDeclarable');
          case 'invalid_provenance':
            return refused('refusedProvenanceText');
          case 'invalid_idempotency_key':
            return refused('requestUnidentified');
          default:
            return refused('invalidProvenance');
        }
      case 'unauthorized':
      case 'forbidden':
      case 'notFound':
        return refused('cannotDeclare');
      case 'error':
        return { status: 'uncertain', command };
      case 'conflict':
        return refused('writeFailed');
    }
    return refused('writeFailed');
  }

  if (view.status === 'loading')
    return <ClarityLoadingState label={t('loading')} />;
  if (view.status !== 'ready')
    return (
      <ClarityErrorState
        title={view.status === 'denied' ? t('denied') : t('loadFailed')}
        action={
          view.status === 'error' ? (
            <ClarityButton size="small" onClick={() => void load()}>
              {t('retry')}
            </ClarityButton>
          ) : undefined
        }
      />
    );
  const { value } = view;
  const sending = feedback.status === 'sending';
  return (
    <section
      className="clarity-agent-pieces"
      aria-labelledby={`${owner}-title`}
    >
      <div className="clarity-agent-intro">
        <h5 id={`${owner}-title`}>{t('piecesTitle')}</h5>
        <p className="clarity-agent-note">{t('piecesIntro')}</p>
        {value.pieces.length > 0 && (
          <p
            className={
              value.originalsEstablished
                ? 'clarity-agent-success'
                : 'clarity-agent-warning'
            }
          >
            {value.originalsEstablished
              ? t('originalsEstablished')
              : t('originalsNotEstablished')}
          </p>
        )}
        {!value.canDeclare && value.pieces.length > 0 && (
          <p className="clarity-agent-note">{t('cannotDeclare')}</p>
        )}
      </div>
      {import.meta.env.VITE_AUDIT_CASE_AUDIO_ENABLED === 'true' && (
        <ClarityCaseAudio
          key={reviewDownloadScope(owner, access.actor, 'audio')}
          caseId={caseId}
          transport={transport}
        />
      )}
      {value.pieces.length === 0 ? (
        <ClarityEmptyState title={t('piecesEmpty')} />
      ) : (
        <ul className="clarity-agent-list">
          {value.pieces.map((piece) => (
            <li key={piece.pieceId} className="clarity-agent-piece">
              <PieceEntry
                piece={piece}
                canDeclare={value.canDeclare}
                disabled={sending}
                formatDateTime={formatDateTime}
                onDeclare={(body) =>
                  void send({
                    pieceId: piece.pieceId,
                    path: `/audit-assistance/cases/${encodeURIComponent(caseId)}/pieces/${encodeURIComponent(piece.pieceId)}/provenance`,
                    body: JSON.stringify(body),
                    key: crypto.randomUUID(),
                  })
                }
              />
              {feedback.status !== 'idle' &&
                (feedback.status === 'sending' ||
                feedback.status === 'uncertain'
                  ? feedback.command.pieceId
                  : feedback.pieceId) === piece.pieceId && (
                  <PieceFeedback
                    feedback={feedback}
                    onRetry={(command) => void send(command)}
                  />
                )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PieceFeedback({
  feedback,
  onRetry,
}: Readonly<{
  feedback: Exclude<Feedback, { status: 'idle' }>;
  onRetry: (command: Command) => void;
}>) {
  const t = useAgentReviewCopy();
  switch (feedback.status) {
    case 'sending':
      return <p role="status">{t('declaring')}</p>;
    case 'done':
      return (
        <p className="clarity-agent-success" role="status">
          {feedback.message}
        </p>
      );
    case 'refused':
      return (
        <p className="clarity-agent-alert" role="alert">
          {feedback.message}
        </p>
      );
    case 'uncertain':
      return (
        <div className="clarity-agent-alert" role="alert">
          <p>{t('writeUncertain')}</p>
          <ClarityButton
            variant="secondary"
            size="small"
            onClick={() => onRetry(feedback.command)}
          >
            {t('retryWrite')}
          </ClarityButton>
        </div>
      );
  }
}

type Declaration = Readonly<{
  kind: DeclaredProvenance;
  originalSha256?: string;
  note?: string;
}>;

function PieceEntry({
  piece,
  canDeclare,
  disabled,
  formatDateTime,
  onDeclare,
}: Readonly<{
  piece: Piece;
  canDeclare: boolean;
  disabled: boolean;
  formatDateTime: (value: string) => string;
  onDeclare: (body: Declaration) => void;
}>) {
  const t = useAgentReviewCopy();
  const labels = usePieceLabels();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<DeclaredProvenance>('declared_original');
  const [sha, setSha] = useState('');
  const [note, setNote] = useState('');
  const [attempted, setAttempted] = useState(false);
  const noteMissing = kind === 'declared_technical_copy' && !note.trim();
  const shaInvalid =
    kind === 'declared_technical_copy' &&
    sha.trim() !== '' &&
    !SHA256.test(sha.trim().toLowerCase());

  function submit() {
    setAttempted(true);
    if (noteMissing || shaInvalid) return;
    onDeclare({
      kind,
      ...(kind === 'declared_technical_copy' && sha.trim()
        ? { originalSha256: sha.trim().toLowerCase() }
        : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    setOpen(false);
    setAttempted(false);
  }

  return (
    <article className="clarity-agent-group" aria-label={piece.documentTitle}>
      <div className="clarity-agent-group-head">
        <strong>{piece.documentTitle}</strong>
        <span className="clarity-agent-meta">
          {labels.category(piece.category)} ·{' '}
          {formatMessage(t('pieceVersion'), { number: piece.versionNumber })}
          {piece.sha256 && <> · SHA-256 {piece.sha256.slice(0, 12)}…</>}
        </span>
      </div>
      <PieceStandingBadges standing={piece} />
      <p className="clarity-agent-reading">
        <ClarityBadge tone={readingTone(piece.state)}>
          {readingLabel(t, formatMessage, piece)}
        </ClarityBadge>
      </p>
      {piece.state !== 'readable' && (
        <p className="clarity-agent-note">{t('readingUnknown')}</p>
      )}
      <details className="clarity-agent-history">
        <summary>{t('declarationHistory')}</summary>
        {piece.declarations.length === 0 ? (
          <p className="clarity-agent-empty">{t('noDeclarations')}</p>
        ) : (
          <ol>
            {piece.declarations.map((entry) => (
              <li key={entry.declarationId}>
                {formatMessage(t('declarationLine'), {
                  kind: provenanceLabel(t, entry.kind),
                  actor: entry.actor.displayName,
                  date: formatDateTime(entry.recordedAt),
                })}
                {entry.note && <> — {entry.note}</>}
                {entry.originalSha256 && (
                  <> · SHA-256 {entry.originalSha256.slice(0, 12)}…</>
                )}
              </li>
            ))}
          </ol>
        )}
      </details>
      {canDeclare && piece.sha256 !== null && !open && (
        <div className="clarity-agent-actions">
          <ClarityButton
            variant="soft"
            size="small"
            disabled={disabled}
            onClick={() => setOpen(true)}
          >
            {t('declareProvenance')}
          </ClarityButton>
        </div>
      )}
      {open && (
        <form
          className="clarity-agent-form"
          aria-label={t('declareProvenance')}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <ClarityField label={t('declareKind')}>
            {(control) => (
              <Select
                id={control.id}
                describedBy={control['aria-describedby']}
                invalid={control['aria-invalid']}
                value={kind}
                onValueChange={(value) => {
                  const found = DECLARED_PROVENANCES.find(
                    (entry) => entry === value,
                  );
                  if (found) setKind(found);
                }}
                options={DECLARED_PROVENANCES.map((entry) => ({
                  value: entry,
                  label: provenanceLabel(t, entry),
                }))}
                disabled={disabled}
              />
            )}
          </ClarityField>
          {kind === 'declared_technical_copy' && (
            <ClarityField
              label={t('originalSha256')}
              error={
                attempted && shaInvalid ? t('declarationShaInvalid') : undefined
              }
            >
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  value={sha}
                  maxLength={64}
                  disabled={disabled}
                  onChange={(event) => setSha(event.target.value)}
                />
              )}
            </ClarityField>
          )}
          <ClarityField
            label={t('declarationNote')}
            error={
              attempted && noteMissing
                ? t('declarationNoteRequired')
                : undefined
            }
          >
            {(control) => (
              <textarea
                {...control}
                className="clarity-input"
                value={note}
                maxLength={500}
                rows={2}
                disabled={disabled}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </ClarityField>
          <div className="clarity-agent-actions">
            <ClarityButton type="submit" size="small" disabled={disabled}>
              {t('recordDeclaration')}
            </ClarityButton>
            <ClarityButton
              variant="quiet"
              size="small"
              disabled={disabled}
              onClick={() => {
                setOpen(false);
                setAttempted(false);
              }}
            >
              {t('cancel')}
            </ClarityButton>
          </div>
        </form>
      )}
    </article>
  );
}
