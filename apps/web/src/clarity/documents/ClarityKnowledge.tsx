import { BookOpen, Download, History, Search } from 'lucide-react';
import {
  knowledgeAuthority,
  knowledgeEvidenceKey,
  useKnowledgeEvidence,
  type KnowledgeEvidenceOwnerProps,
  type KnowledgeEvidenceProps,
} from '../../knowledge-evidence/KnowledgeEvidenceWorkspace';
import { useKnowledgeCopy } from '../../knowledge-evidence/knowledge.copy';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityField } from '../components/ClarityField';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useClarityDocumentsCopy } from './clarity-documents.copy';
import './clarity-documents.css';

/**
 * The Clarity Knowledge view of Documents (#1543): literal passage search in
 * the admitted Knowledge Items, the inventory of current sources, an exact
 * cited version reopened as it was, and the exact source PDF downloaded only
 * after its fingerprint matches. It renders the same session as the current
 * interface.
 */
export function ClarityKnowledge(props: KnowledgeEvidenceProps) {
  const authority = knowledgeAuthority(props.actor);
  return authority ? (
    <ClarityKnowledgeSession
      key={knowledgeEvidenceKey(authority, props.authorityGeneration)}
      {...props}
      authority={authority}
    />
  ) : null;
}

function ClarityKnowledgeSession(props: KnowledgeEvidenceOwnerProps) {
  const copy = useKnowledgeCopy();
  const clarity = useClarityDocumentsCopy();
  const { locale } = useInterfaceLocale();
  const languages = new Intl.DisplayNames([locale], { type: 'language' });
  const languageName = (code: string) => languages.of(code) ?? code;
  const {
    query,
    setQuery,
    view,
    setView,
    recovery,
    heading,
    retire,
    list,
    open,
    download,
  } = useKnowledgeEvidence(props);
  if (recovery.denied)
    return (
      <section
        id="knowledge-evidence"
        tabIndex={-1}
        className="clarity-knowledge"
        aria-label={clarity.knowledgeTab}
      >
        <ClarityErrorState
          title={copy('denied')}
          action={
            <ClarityButton
              onClick={() => {
                recovery.retry();
                void list();
              }}
            >
              {copy('retry')}
            </ClarityButton>
          }
        />
      </section>
    );
  const busy =
    view.kind === 'loading' ||
    (view.kind === 'citation' && view.pdf === 'pending');
  return (
    <section
      id="knowledge-evidence"
      tabIndex={-1}
      className="clarity-knowledge"
      aria-label={clarity.knowledgeTab}
    >
      <ClarityCard>
        <form
          className="clarity-knowledge-search"
          onSubmit={(event) => {
            event.preventDefault();
            void list({ query });
          }}
        >
          <Search aria-hidden="true" />
          <ClarityField label={copy('query')} labelHidden>
            {(control) => (
              <textarea
                {...control}
                className="clarity-input"
                rows={1}
                value={query}
                onChange={(event) => {
                  retire();
                  setQuery(event.target.value);
                  setView({ kind: 'idle' });
                }}
              />
            )}
          </ClarityField>
          <div className="clarity-document-actions">
            <ClarityButton type="submit" variant="primary" disabled={busy}>
              {copy('search')}
            </ClarityButton>
            <ClarityButton onClick={() => void list()}>
              {copy('inventory')}
            </ClarityButton>
          </div>
        </form>
      </ClarityCard>
      {view.kind === 'loading' && (
        <ClarityLoadingState label={copy('loading')} />
      )}
      {view.kind === 'failure' && (
        <ClarityErrorState
          title={copy(view.reason)}
          action={
            <ClarityButton
              onClick={() => void list({ query: query || undefined })}
            >
              {copy('retry')}
            </ClarityButton>
          }
        />
      )}
      {view.kind === 'inventory' && (
        <ClarityCard title={copy('inventory')}>
          {view.items.length === 0 ? (
            <ClarityEmptyState title={copy('empty')} />
          ) : (
            <ul className="clarity-list clarity-knowledge-sources">
              {view.items.map((source) => (
                <li key={source.sourceId}>
                  <span className="clarity-document-icon" aria-hidden="true">
                    <BookOpen />
                  </span>
                  <div className="clarity-document-row-main">
                    <strong>{source.title}</strong>
                    <p className="clarity-document-row-meta">
                      <span>{copy('exact')}</span>
                      <span>{languageName(source.language)}</span>
                    </p>
                  </div>
                  <ClarityBadge
                    tone={
                      source.versionStatus === 'official'
                        ? 'success'
                        : 'neutral'
                    }
                  >
                    {copy(source.versionStatus)}
                  </ClarityBadge>
                </li>
              ))}
            </ul>
          )}
          {view.nextCursor && (
            <ClarityButton
              onClick={() =>
                void list({ cursor: view.nextCursor ?? undefined })
              }
            >
              {copy('more')}
            </ClarityButton>
          )}
        </ClarityCard>
      )}
      {view.kind === 'search' && (
        <ClarityCard title={clarity.passages}>
          {view.items.length === 0 ? (
            <ClarityEmptyState title={copy('noMatch')} />
          ) : (
            <ul className="clarity-knowledge-passages">
              {view.items.map((citation) => (
                <li
                  key={JSON.stringify([
                    citation.source.sourceId,
                    citation.locator,
                  ])}
                >
                  <figure>
                    <blockquote>{citation.text}</blockquote>
                    <figcaption>
                      <h3>{citation.source.title}</h3>
                      <span>
                        {languageName(citation.source.language)} ·{' '}
                        {citation.locator}
                      </span>
                    </figcaption>
                  </figure>
                  <div className="clarity-document-actions">
                    <ClarityButton
                      size="small"
                      onClick={() => void open(citation, 'current')}
                    >
                      {copy('open')}
                    </ClarityButton>
                    <ClarityButton
                      size="small"
                      onClick={() => void download(citation, 'current')}
                    >
                      <Download aria-hidden="true" />
                      {copy('download')}
                    </ClarityButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {view.nextCursor && (
            <ClarityButton
              onClick={() =>
                void list({
                  query: view.query,
                  cursor: view.nextCursor ?? undefined,
                })
              }
            >
              {copy('more')}
            </ClarityButton>
          )}
        </ClarityCard>
      )}
      {view.kind === 'citation' && (
        <article
          className="clarity-card clarity-knowledge-citation"
          aria-label={view.citation.source.title}
        >
          <div className="clarity-card-head">
            <h2 ref={heading} tabIndex={-1}>
              {view.citation.source.title}
            </h2>
            <ClarityBadge
              tone={
                view.citation.source.versionStatus === 'official'
                  ? 'success'
                  : 'neutral'
              }
            >
              {copy(view.citation.source.versionStatus)}
            </ClarityBadge>
          </div>
          <blockquote className="clarity-knowledge-passage">
            {view.citation.text}
          </blockquote>
          {view.mode === 'historical' && (
            <p className="clarity-knowledge-historical">
              <History aria-hidden="true" />
              {copy('historical')}
            </p>
          )}
          <p className="clarity-documents-note">{copy('exact')}</p>
          <dl className="clarity-document-facts-list">
            <div>
              <dt>{copy('language')}</dt>
              <dd>{languageName(view.citation.source.language)}</dd>
            </div>
            <div>
              <dt>{copy('locator')}</dt>
              <dd className="knowledge-locator">{view.citation.locator}</dd>
            </div>
            <div>
              <dt>{copy('retrieved')}</dt>
              <dd>
                <time dateTime={view.citation.retrievedAt}>
                  {new Intl.DateTimeFormat(locale, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    fractionalSecondDigits: 3,
                    timeZone: 'UTC',
                    timeZoneName: 'short',
                  }).format(new Date(view.citation.retrievedAt))}
                </time>
              </dd>
            </div>
          </dl>
          {view.pdf === 'pending' && <p role="status">{copy('loading')}</p>}
          {view.pdf === 'failure' && (
            <p className="clarity-documents-feedback" role="alert">
              {copy('pdfFailure')}
            </p>
          )}
          <div className="clarity-document-actions">
            <ClarityButton
              variant="primary"
              disabled={view.pdf === 'pending'}
              onClick={() => void download(view.citation, view.mode)}
            >
              <Download aria-hidden="true" />
              {copy('download')}
            </ClarityButton>
            <ClarityButton
              disabled={view.pdf === 'pending'}
              onClick={() => void open(view.citation, 'historical')}
            >
              {copy('history')} — {view.citation.source.title}
            </ClarityButton>
            {view.mode === 'historical' && (
              <ClarityButton variant="quiet" onClick={() => void list()}>
                {copy('current')}
              </ClarityButton>
            )}
          </div>
        </article>
      )}
    </section>
  );
}
