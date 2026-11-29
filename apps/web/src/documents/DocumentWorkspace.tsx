import { usePaymentEvidenceCopy } from '../payment-evidence/payment-evidence.copy';
import { SectionVisibility } from '../production-shell/section-visibility';
import { handleAuthenticatedAccessRejection } from '../api/latest-authenticated-request';
import { useRequestLifetime } from '../api/use-actor-requests';
import {
  useScopedOperationGroup,
  type PendingOperation,
} from '../api/use-scoped-operation';
import { documentNativeAuthority } from './document-native-authority';
import { useAuthorityLifetime } from '../access/use-authority-lifetime';
import {
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  DEFAULT_REGISTRATION_FAMILY,
  WORKSPACE_FAMILIES,
  documentHas,
  familyScreen,
  isWorkspaceDocument,
  isWorkspaceFamily,
  useDocumentFamilyAuthority,
  useDocumentFamilyCopies,
  withoutProtectedRelation,
  type SourceRegistrationProps,
  type WorkspaceDocument,
  type WorkspaceDocumentDetail,
  type WorkspaceFamily,
} from './document-family-registry';
import type { ActorContext } from '../access-types';
import { grantOf, holds } from '../access/company-grants';
import { captureOf } from './document-grants';
import type { BrowserIdentity } from '../access-composition';
import { createAuthenticatedApiClient } from '../api/authenticated-api-client';
import {
  readClients,
  readDocumentCorrectionReceipt,
  readDocumentDetail,
  readDocuments,
  type DocumentProjectAssociation,
} from './document-response';
import { useDocumentsCopy } from './documents.copy';
import { DocumentCorrectionHistory } from './DocumentCorrectionHistory';
import { DocumentVersions } from './DocumentVersions';
import { formatApplicationDateTime } from '../presentation/date-time';
import { Select } from '../presentation/Select';
import './documents.css';
type WorkingDocument = WorkspaceDocument;
type WorkingDocumentDetail = WorkspaceDocumentDetail;
type Load =
  | { status: 'loading' | 'error' | 'denied' }
  | {
      status: 'ready';
      documents: WorkingDocument[];
      clients: Array<{ id: string; displayName: string }>;
      /**
       * The Client identity revision the rows' derived dossier projections were
       * read under. Only rows read under the current revision are compared with
       * a dossier restriction.
       */
      identityRevision: number;
      /**
       * The list read under this revision failed and the rows above were kept.
       * It is consulted only while those rows are not current.
       */
      refreshFailedUnder?: number;
    };
/** Either the existing free-text filter or one exact dossier identity is active. */
type DocumentFilter =
  | { kind: 'text'; query: string }
  | { kind: 'client'; clientDossierId: string; displayName: string };
function documentFilterText(value: string) {
  // Preserve other languages' letters while comparing Romanian spelling variants.
  return value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[ăâ]/gu, 'a')
    .replace(/î/gu, 'i')
    .replace(/[șş]/gu, 's')
    .replace(/[țţ]/gu, 't');
}
/** One request to open a Document; a newer request id supersedes older ones. */
export type DocumentOpenTarget =
  | string
  | { documentId: string; focus?: 'document'; sourceSignal?: AbortSignal };
export type RequestedDocument = Exclude<DocumentOpenTarget, string> & {
  requestId: number;
};
export type DocumentWorkspaceProps = {
  actor: ActorContext;
  identity: BrowserIdentity;
  onActivityRecorded?: () => void | Promise<void>;
  clientFilter?: { clientDossierId: string; displayName: string };
  /** Increases when Client identities change, so derived targets are re-read. */
  clientIdentityRevision?: number;
  onOpenClientDossier?: (clientDossierId: string) => void;
  /**
   * The latest request to open one Document by its stable id. A new request id
   * opens it once, like choosing its row; a request this workspace was mounted
   * with is never replayed.
   */
  requestedDocument?: RequestedDocument;
  /** Offered only while the shell can open Projects; the owner reads it fresh. */
  onOpenProject?: (projectId: string) => void;
  /** A refused Version command revalidates the actor through the shell. */
  onCompanyContextRejected?: (companyId: string) => Promise<void> | void;
  onActorRevalidated?: (actor: ActorContext) => Promise<void> | void;
  onWorkspaceAccessRejected?: () => Promise<void> | void;
  onSelectPaymentEvidence?: (documentId?: string) => void;
  onProtectedWorkChange?: (protectedWork: boolean) => void;
  onProtectedReceivedAddendumWorkChange?: (protectedWork: boolean) => void;
};

/**
 * The owner key of one Document session. A different member, Company or
 * Document registrar grant starts a fresh session in either interface.
 */
export function documentSessionKey({
  actor,
}: Pick<DocumentWorkspaceProps, 'actor'>): string {
  const company = actor.activeCompany;
  return JSON.stringify([
    actor.workspaceId,
    actor.workspaceMembershipId,
    company?.id,
    ...captureOf(grantOf(company, 'company_document_registrar')),
  ]);
}

export function DocumentWorkspace(props: DocumentWorkspaceProps) {
  return <DocumentSession key={documentSessionKey(props)} {...props} />;
}

/**
 * The reads, drafts, holds and commands of one Document session. The current
 * interface and the Clarity register render the same session, so each request,
 * draft and protected command keeps exactly one owner in either interface.
 */
export function useDocumentSession({
  actor,
  identity,
  onActivityRecorded = () => undefined,
  clientFilter,
  clientIdentityRevision = 0,
  requestedDocument,
  onCompanyContextRejected,
  onActorRevalidated,
  onWorkspaceAccessRejected,
  onProtectedWorkChange,
  onProtectedReceivedAddendumWorkChange,
}: DocumentWorkspaceProps) {
  const copy = useDocumentsCopy();
  const familyCopies = useDocumentFamilyCopies();
  const captureActorRecovery = useAuthorityLifetime(
    JSON.stringify(actor),
    identity,
  );
  const lifetime = useRequestLifetime(
    identity,
    JSON.stringify([
      actor.active,
      actor.internalUserId,
      actor.workspaceId,
      actor.workspaceMembershipId,
      actor.activeCompany?.id,
      documentNativeAuthority(actor, DEFAULT_REGISTRATION_FAMILY)?.metadata,
      identity.loaded,
      identity.signedIn,
    ]),
  );
  const paymentCopy = usePaymentEvidenceCopy();
  const sectionVisible = useContext(SectionVisibility);
  const [receivedBusy, setReceivedBusy] = useState(false);
  const [versionWorkProtected, setVersionWorkProtected] = useState(false);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const focusedRequest = useRef<number | undefined>(undefined);
  const [focusRequest, setFocusRequest] = useState<number | undefined>(
    undefined,
  );
  const [state, setState] = useState<Load>({ status: 'loading' });
  const [filter, setFilter] = useState<DocumentFilter>({
    kind: 'text',
    query: '',
  });
  const [detail, setDetail] = useState<WorkingDocumentDetail>();
  const [revision, setRevision] = useState(0);
  const [clientId, setClientId] = useState('');
  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState('');
  const [url, setUrl] = useState('');
  const [family, setFamily] = useState<WorkspaceFamily>(
    DEFAULT_REGISTRATION_FAMILY,
  );
  /** `registered`: a confirmed registration that did not replace the view. */
  const [mutation, setMutation] = useState<
    'idle' | 'pending' | 'error' | 'registered'
  >('idle');
  const [editing, setEditing] = useState(false);
  const [correction, setCorrection] = useState<
    | 'idle'
    | 'pending'
    | 'saved'
    | 'saved-refresh-failed'
    | 'unchanged'
    | 'unchanged-refresh-failed'
    | 'uncertain'
    | 'conflict'
    | 'denied'
  >('idle');
  /**
   * The opened Document still owes a derived refresh for one Client identity
   * revision. Only a detail read that started under that revision settles it;
   * until then its dossier target is withheld.
   */
  const [staleDossier, setStaleDossier] = useState<{
    documentId: string;
    revision: number;
  }>();
  /**
   * The Client identity revision that debt already accounts for. A newer one is
   * applied while rendering, before anything is committed, so not even the
   * first commit of a union or reversal offers a superseded dossier target.
   */
  const [knownClientIdentityRevision, setKnownClientIdentityRevision] =
    useState(clientIdentityRevision);
  if (knownClientIdentityRevision !== clientIdentityRevision) {
    setKnownClientIdentityRevision(clientIdentityRevision);
    setStaleDossier(
      detail
        ? { documentId: detail.id, revision: clientIdentityRevision }
        : undefined,
    );
  }
  const protectedWorkActive =
    editing ||
    correction === 'pending' ||
    correction === 'uncertain' ||
    receivedBusy ||
    versionWorkProtected;
  const protectedWorkInProgress = useRef(protectedWorkActive);
  useLayoutEffect(() => {
    protectedWorkInProgress.current = protectedWorkActive;
  });
  /**
   * A dossier restriction arrived while a protected command was open; the
   * detail it would have retired is reconciled once that correction ends.
   */
  const restrictionAwaitsProtectedWork = useRef(false);
  /**
   * The registration attempt in flight. A requested Document waits for it, so
   * that command, its key and its draft are never aborted or replaced.
   */
  const [registrationInFlight, setRegistrationInFlight] =
    useState<PendingOperation>();
  /**
   * A requested Document not yet opened. It waits for a registration in flight
   * or a protected draft, and a newer request replaces it.
   */
  const [heldRequest, setHeldRequest] = useState<RequestedDocument>();
  /** A request this workspace was mounted with counts as already accepted. */
  const acceptedRequestId = useRef(requestedDocument?.requestId);
  const activeFilter = useRef(filter);
  useLayoutEffect(() => {
    activeFilter.current = filter;
  });
  const registrationPayload = JSON.stringify(
    familyScreen(family).referenceUrl
      ? { clientId, title, purpose, url }
      : { clientId, title, purpose, type: family },
  );
  /** The registration draft as the member holds it now, as a command payload. */
  const currentRegistrationPayload = useRef(registrationPayload);
  useLayoutEffect(() => {
    currentRegistrationPayload.current = registrationPayload;
  });
  const listReady = useRef(false);
  useLayoutEffect(() => {
    listReady.current = state.status === 'ready';
  });
  const identityRevision = useRef(clientIdentityRevision);
  useLayoutEffect(() => {
    identityRevision.current = clientIdentityRevision;
  });
  const commands = useScopedOperationGroup(
    JSON.stringify([lifetime, 'commands']),
  );
  const detailRead = useScopedOperationGroup(
    JSON.stringify([lifetime, 'detail']),
  );
  const detailReadFamily = useRef<WorkspaceFamily | undefined>(undefined);
  const listRequest = useScopedOperationGroup(
    JSON.stringify([lifetime, 'list']),
  );
  const dossierRefresh = useScopedOperationGroup(
    JSON.stringify([lifetime, 'dossier', detail?.id]),
  );
  const startedListWrites = useRef(0);
  const publishedListWrite = useRef(0);
  /**
   * Confirmed registrations missing from a list read that started before the
   * POST completed. The first list started after confirmation retires the
   * overlay and owns the row's current derived Client projection.
   */
  const confirmedRegistrations = useRef(
    new Map<
      string,
      { document: WorkingDocument; listSequenceAtConfirmation: number }
    >(),
  );
  const receivedRegistrationOrigin = useRef<
    { filter: DocumentFilter; identityRevision: number } | undefined
  >(undefined);
  const retry = useRef<{ payload: string; key: string } | undefined>(undefined);
  const correctionRetry = useRef<
    { documentId: string; payload: string; key: string } | undefined
  >(undefined);
  /**
   * The working revision an open correction draft was started from. A detail
   * refreshed by a Version command never rebases it: saving follows the
   * delivered stale path.
   */
  const correctionRevision = useRef<number | undefined>(undefined);
  /** The detail and list re-read after a Version command; never a mutation. */
  const versionRefresh = useScopedOperationGroup(
    JSON.stringify([lifetime, 'version-refresh', detail?.id]),
  );
  const companyId = actor.activeCompany?.id;
  const hostProtected =
    protectedWorkActive || registrationInFlight !== undefined;
  useEffect(() => {
    onProtectedWorkChange?.(hostProtected);
    return () => onProtectedWorkChange?.(false);
  }, [hostProtected, onProtectedWorkChange]);
  const addendumProtected =
    hostProtected &&
    ((receivedBusy && familyScreen(family).separateProtectedWork) ||
      (detail !== undefined &&
        familyScreen(detail.type).separateProtectedWork));
  useEffect(() => {
    onProtectedReceivedAddendumWorkChange?.(addendumProtected);
    return () => onProtectedReceivedAddendumWorkChange?.(false);
  }, [addendumProtected, onProtectedReceivedAddendumWorkChange]);
  const canRead = holds(
    actor.activeCompany,
    'company_document_registrar',
    'document.read',
  );
  const familyAuthority = useDocumentFamilyAuthority({
    actor,
    identity,
    sectionVisible,
    clientIdentityRevision,
  });
  const familyCaptures = familyAuthority.captures;
  const currentFamilyCaptures = useRef(familyCaptures);
  useLayoutEffect(() => {
    currentFamilyCaptures.current = familyCaptures;
  });
  const previousFamilyCaptures = useRef(familyCaptures);
  useLayoutEffect(() => {
    const previous = previousFamilyCaptures.current;
    previousFamilyCaptures.current = familyCaptures;
    const retired = (type: WorkspaceFamily) =>
      previous[type] !== familyCaptures[type];
    if (!WORKSPACE_FAMILIES.some(retired)) return;
    if (detailReadFamily.current && retired(detailReadFamily.current))
      detailRead.retire();
    // Retire cached rows/read replies before paint, without unmounting an unrelated PDF owner.
    for (const [id, entry] of confirmedRegistrations.current)
      if (retired(entry.document.type))
        confirmedRegistrations.current.delete(id);
    setState((current) =>
      current.status === 'ready'
        ? {
            ...current,
            documents: current.documents.filter(
              (document) => !retired(document.type),
            ),
          }
        : current,
    );
    const detailRetired = detail !== undefined && retired(detail.type);
    const registrationRetired = detail === undefined && retired(family);
    if (!detailRetired && !registrationRetired) return;
    setEditing(false);
    setCorrection('idle');
    setStaleDossier(undefined);
    setMutation('idle');
    setTitle('');
    setPurpose('');
    setUrl('');
    setClientId('');
    correctionRetry.current = undefined;
    correctionRevision.current = undefined;
    if (detailRetired) {
      detailRead.retire();
      commands.retire();
      versionRefresh.retire();
      dossierRefresh.retire();
      setDetail(undefined);
    }
    if (registrationRetired) {
      registrationInFlight?.retire();
      setRegistrationInFlight(undefined);
      retry.current = undefined;
      setFamily(DEFAULT_REGISTRATION_FAMILY);
    }
  }, [familyAuthority.capturesKey, detail, family]);
  function readVisibleDocuments(value: unknown): WorkingDocument[] {
    return readDocuments(value)
      .filter(isWorkspaceDocument)
      .filter(
        (document) =>
          familyCaptures[document.type] ===
            currentFamilyCaptures.current[document.type] &&
          familyAuthority.readable(document.type),
      )
      .map(withoutProtectedRelation);
  }
  function readVisibleDetail(
    value: unknown,
    expectedId?: string,
  ): WorkingDocumentDetail {
    const document = readDocumentDetail(value);
    if (
      !isWorkspaceDocument(document) ||
      document.companyId !== companyId ||
      (expectedId !== undefined && document.id !== expectedId) ||
      familyCaptures[document.type] !==
        currentFamilyCaptures.current[document.type] ||
      !familyAuthority.readable(document.type)
    )
      throw new Error('Unavailable Document family');
    return withoutProtectedRelation(document);
  }

  const canRegister = holds(
    actor.activeCompany,
    'company_document_registrar',
    'document.register',
  );
  const canCorrect =
    holds(
      actor.activeCompany,
      'company_document_registrar',
      'document.correct',
    ) &&
    holds(
      actor.activeCompany,
      'company_document_registrar',
      'document.reference.read',
    );
  /** A read association stays hidden while the current actor lacks Project read. */
  const canReadProjects = holds(
    actor.activeCompany,
    'company_project_access',
    'project.read',
  );
  /**
   * Reserves the ordering slot of a publication that happens after an await.
   * The loaded rows have one owner and one monotonic order, so a delayed older
   * response can never overwrite the rows published by a newer one.
   */
  function reserveListWrite(): number {
    startedListWrites.current += 1;
    return startedListWrites.current;
  }
  function publishList(sequence: number, next: (current: Load) => Load): void {
    if (sequence < publishedListWrite.current) return;
    publishedListWrite.current = sequence;
    setState(next);
  }
  /**
   * Reports a failed refresh of the loaded rows in its ordering slot. Once a
   * newer read has published, the failure is obsolete and reports nothing. It
   * carries no rows, so it leaves the slot open to an older read's rows.
   */
  function publishListRefreshFailure({
    sequence,
    startedUnderRevision,
  }: {
    sequence: number;
    startedUnderRevision: number;
  }): void {
    if (sequence < publishedListWrite.current) return;
    setMutation('error');
    setState((current) =>
      current.status === 'ready'
        ? { ...current, refreshFailedUnder: startedUnderRevision }
        : current,
    );
  }
  function includeConfirmedRegistrations(
    documents: WorkingDocument[],
    listSequence?: number,
  ): WorkingDocument[] {
    const loadedIds = new Set(documents.map((document) => document.id));
    const missingConfirmed: WorkingDocument[] = [];
    for (const [documentId, confirmation] of confirmedRegistrations.current) {
      if (
        listSequence !== undefined &&
        listSequence > confirmation.listSequenceAtConfirmation
      ) {
        confirmedRegistrations.current.delete(documentId);
      } else if (!loadedIds.has(documentId)) {
        missingConfirmed.push(confirmation.document);
      }
    }
    return missingConfirmed.length === 0
      ? documents
      : [...missingConfirmed, ...documents];
  }
  /**
   * A detail read that lands settles the derived-refresh debt only when no
   * Client identity change happened after it started; otherwise the Document
   * it published may carry a superseded dossier target and stays owed.
   */
  function settleDetailRead(
    document: WorkingDocument,
    startedUnderRevision: number,
  ): void {
    const documentId = document.id;
    setStaleDossier((current) => {
      const revision = identityRevision.current;
      if (revision === startedUnderRevision) return undefined;
      return current?.documentId === documentId && current.revision === revision
        ? current
        : { documentId, revision };
    });
    if (identityRevision.current === startedUnderRevision)
      adoptConfirmedRegistration(document);
  }
  /**
   * A current read of a confirmed registration replaces the projection its
   * overlay row was published with. Only the row the overlay itself published
   * is replaced; a row published by a list read stays owned by that read.
   */
  function adoptConfirmedRegistration(document: WorkingDocument): void {
    const confirmation = confirmedRegistrations.current.get(document.id);
    if (!confirmation) return;
    const overlaid = confirmation.document;
    confirmedRegistrations.current.set(document.id, {
      ...confirmation,
      document,
    });
    setState((current) =>
      current.status === 'ready'
        ? {
            ...current,
            documents: current.documents.map((row) =>
              row === overlaid ? document : row,
            ),
          }
        : current,
    );
  }
  // A different Company, member or Document authority retires the presentation
  // owned by this module, including the drafts and held requests started under
  // it and the rows loaded under it, which the load below replaces.
  useLayoutEffect(() => {
    publishList(reserveListWrite(), () => ({ status: 'loading' }));
    setDetail(undefined);
    setFilter({ kind: 'text', query: '' });
    setClientId('');
    setTitle('');
    setPurpose('');
    setUrl('');
    setMutation('idle');
    setEditing(false);
    setCorrection('idle');
    setStaleDossier(undefined);
    restrictionAwaitsProtectedWork.current = false;
    setRegistrationInFlight(undefined);
    setHeldRequest(undefined);
    retry.current = undefined;
    correctionRetry.current = undefined;
    confirmedRegistrations.current.clear();
    correctionRevision.current = undefined;
    detailRead.retire();
    commands.retire();
    versionRefresh.retire();
    return () => {
      detailRead.retire();
      commands.retire();
      versionRefresh.retire();
    };
  }, [
    lifetime,
    companyId,
    canRead,
    canCorrect,
    actor.workspaceId,
    actor.workspaceMembershipId,
  ]);
  // A confirmed Client union or reversal moves the derived dossier target of
  // already loaded rows. They are re-read here, by their single owner, instead
  // of through a competing request: an initial or retried read that is still
  // in flight is superseded rather than raced. Drafts and retryable commands
  // are untouched, because only the loaded rows are republished.
  useEffect(() => {
    const request = listRequest.beginLatest();
    if (!request) return;
    const recoveryIsCurrent = captureActorRecovery();
    const sequence = reserveListWrite();
    if (!companyId || !canRead) {
      publishList(sequence, () => ({ status: 'denied' }));
      return request.retire;
    }
    if (!listReady.current)
      publishList(sequence, () => ({ status: 'loading' }));
    void (async () => {
      try {
        const api = await createAuthenticatedApiClient(identity);
        if (request.signal.aborted) return;
        const [documents, clients] = await Promise.all([
          api.request('/documents', {
            companyContextId: companyId,
            signal: request.signal,
          }),
          api.request('/clients', {
            companyContextId: companyId,
            signal: request.signal,
          }),
        ]);
        if (request.signal.aborted) return;
        if (
          documents.status === 'unauthorized' ||
          clients.status === 'unauthorized'
        ) {
          if (recoveryIsCurrent()) await identity.rejectSession();
          return;
        }
        if (
          documents.status === 'forbidden' ||
          clients.status === 'forbidden'
        ) {
          publishList(sequence, () => ({ status: 'denied' }));
          return;
        }
        if (documents.status !== 'ok' || clients.status !== 'ok')
          throw new Error('Load failed');
        // Read the payload here: a rejected response must fail closed on this
        // request instead of throwing inside a later React update.
        const loadedDocuments = readVisibleDocuments(documents.value);
        const loadedClients = readClients(clients.value);
        publishList(sequence, () => ({
          status: 'ready',
          documents: includeConfirmedRegistrations(loadedDocuments, sequence),
          clients: loadedClients,
          identityRevision: clientIdentityRevision,
        }));
      } catch {
        if (request.signal.aborted) return;
        // A failed refresh keeps the loaded rows, their open detail and their
        // drafts usable. Only a failed first read, or a dossier restriction
        // that the kept rows can no longer serve, offers the retry.
        if (!listReady.current) {
          publishList(sequence, () => ({ status: 'error' }));
          return;
        }
        publishListRefreshFailure({
          sequence,
          startedUnderRevision: clientIdentityRevision,
        });
      } finally {
        request.release();
      }
    })();
    return request.retire;
  }, [
    lifetime,
    listRequest,
    identity,
    companyId,
    canRead,
    canCorrect,
    actor.workspaceId,
    actor.workspaceMembershipId,
    revision,
    clientIdentityRevision,
    familyAuthority.listCaptureKey,
  ]);
  // The opened Document owes the same derived refresh. An open correction
  // draft and its retryable command keep the exact Document they started from,
  // so the catch-up read waits for that correction to end instead of being
  // skipped and forgotten.
  useEffect(() => {
    if (staleDossier === undefined || protectedWorkActive) return;
    const { documentId, revision } = staleDossier;
    if (!companyId || !canRead || detail?.id !== documentId) {
      setStaleDossier(undefined);
      return;
    }
    const request = dossierRefresh.beginLatest();
    if (!request) return;
    const recoveryIsCurrent = captureActorRecovery();
    void (async () => {
      try {
        const api = await createAuthenticatedApiClient(identity);
        if (request.signal.aborted) return;
        const reopened = await api.request(
          `/documents/${encodeURIComponent(documentId)}`,
          { companyContextId: companyId, signal: request.signal },
        );
        if (request.signal.aborted) return;
        if (reopened.status === 'unauthorized') {
          if (recoveryIsCurrent()) await identity.rejectSession();
          return;
        }
        if (reopened.status === 'forbidden' || reopened.status === 'notFound') {
          publishList(reserveListWrite(), () => ({ status: 'denied' }));
          setStaleDossier(undefined);
          return;
        }
        if (reopened.status !== 'ok') throw new Error('Refresh failed');
        const reloaded = readVisibleDetail(reopened.value, documentId);
        setDetail((current) =>
          current?.id === reloaded.id ? reloaded : current,
        );
        settleDetailRead(reloaded, revision);
      } catch {
        if (!request.signal.aborted) setMutation('error');
      } finally {
        request.release();
      }
    })();
    return request.retire;
  }, [
    staleDossier,
    protectedWorkActive,
    detail?.id,
    companyId,
    canRead,
    identity,
  ]);
  /**
   * Retires the visible detail behind a newly applied dossier restriction,
   * with any ordinary detail read still in flight that would republish it.
   */
  function retireDetailBehindRestriction(): void {
    if (detailRead.isPending()) {
      detailRead.retire();
      setMutation('idle');
    }
    setDetail(undefined);
  }
  useEffect(() => {
    if (!clientFilter) {
      // The shell retired the navigation intent, so a dossier identity that a
      // union or reversal superseded stops restricting the loaded rows.
      restrictionAwaitsProtectedWork.current = false;
      setFilter((current) =>
        current.kind === 'client' ? { kind: 'text', query: '' } : current,
      );
      return;
    }
    setFilter({ kind: 'client', ...clientFilter });
    // The newer navigation supersedes a requested Document still held, as it
    // retires one whose read is in flight.
    setHeldRequest(undefined);
    // Show the restricted references, but never discard an open correction
    // draft or a retryable correction command owned by this module.
    if (protectedWorkInProgress.current) {
      restrictionAwaitsProtectedWork.current = true;
      return;
    }
    retireDetailBehindRestriction();
  }, [clientFilter]);
  // Only a restriction that arrived during the correction is reconciled when
  // it ends; a correction ending under an unchanged restriction keeps its
  // Document and outcome visible.
  useEffect(() => {
    if (protectedWorkActive || !restrictionAwaitsProtectedWork.current) return;
    restrictionAwaitsProtectedWork.current = false;
    retireDetailBehindRestriction();
  }, [protectedWorkActive]);
  // Each new request is accepted once. The shell retiring it also retires the
  // request still held here.
  useEffect(() => {
    if (!requestedDocument) {
      setHeldRequest(undefined);
      return;
    }
    if (requestedDocument.requestId === acceptedRequestId.current) return;
    acceptedRequestId.current = requestedDocument.requestId;
    setHeldRequest(
      requestedDocument.sourceSignal?.aborted ? undefined : requestedDocument,
    );
  }, [requestedDocument]);
  useEffect(() => {
    const source = heldRequest?.sourceSignal;
    if (!source) return;
    const retire = () =>
      setHeldRequest((current) =>
        current?.requestId === heldRequest.requestId ? undefined : current,
      );
    if (source.aborted) retire();
    else source.addEventListener('abort', retire, { once: true });
    return () => source.removeEventListener('abort', retire);
  }, [heldRequest]);
  // The held request opens once nothing it would abort remains: a registration
  // command in flight or a protected correction keeps its body, key and draft.
  // Opening is choosing that Document's row, with one fresh detail read.
  useEffect(() => {
    if (!heldRequest || registrationInFlight || protectedWorkActive) return;
    setHeldRequest(undefined);
    if (companyId && canRead) void open(heldRequest.documentId, heldRequest);
  }, [heldRequest, registrationInFlight, protectedWorkActive]);
  useEffect(() => {
    if (focusRequest === undefined || focusedRequest.current === focusRequest)
      return;
    if (
      requestedDocument?.requestId !== focusRequest ||
      requestedDocument.sourceSignal?.aborted
    ) {
      focusedRequest.current = focusRequest;
      return;
    }
    // A fresh native mount can receive detail before its inventory. Its title
    // is rendered only once that inventory is ready; retain this focus debt.
    if (
      !detail ||
      state.status !== 'ready' ||
      detail.id !== requestedDocument.documentId
    )
      return;
    const current = commands.capture();
    const frame = window.requestAnimationFrame(() => {
      if (
        !current() ||
        !detailHeading.current?.isConnected ||
        requestedDocument.sourceSignal?.aborted
      )
        return;
      focusedRequest.current = focusRequest;
      detailHeading.current.scrollIntoView?.({ block: 'start' });
      detailHeading.current.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [detail, focusRequest, state.status, requestedDocument]);
  async function open(id: string, intent?: RequestedDocument) {
    const source = intent?.sourceSignal;
    if (source?.aborted) return;
    if (!identity.loaded || !identity.signedIn || !actor.active) return;
    commands.retire();
    const request = detailRead.beginLatest();
    if (!request) return;
    const recoveryIsCurrent = captureActorRecovery();
    const financialType =
      state.status === 'ready'
        ? state.documents.find(
            (document) =>
              document.id === id && familyScreen(document.type).financial,
          )?.type
        : undefined;
    detailReadFamily.current =
      state.status === 'ready'
        ? state.documents.find((document) => document.id === id)?.type
        : undefined;
    const financialCapture = financialType && familyCaptures[financialType];
    const financialCurrent = () =>
      !financialType ||
      currentFamilyCaptures.current[financialType] === financialCapture;
    const retireSource = () => {
      request.retire();
      if (!detailRead.isPending()) setMutation('idle');
    };
    source?.addEventListener('abort', retireSource, { once: true });
    const startedUnderRevision = identityRevision.current;
    setDetail(undefined);
    setMutation('pending');
    try {
      const api = await createAuthenticatedApiClient(identity);
      if (request.signal.aborted || !financialCurrent()) return;
      const result = await api.request(`/documents/${encodeURIComponent(id)}`, {
        companyContextId: companyId,
        signal: request.signal,
      });
      if (request.signal.aborted || !financialCurrent()) return;
      if (result.status === 'unauthorized') {
        if (recoveryIsCurrent()) await identity.rejectSession();
        return;
      }
      if (result.status === 'forbidden' || result.status === 'notFound') {
        publishList(reserveListWrite(), () => ({ status: 'denied' }));
        setMutation('idle');
        return;
      }
      if (result.status !== 'ok') throw new Error('Read failed');
      const opened = readVisibleDetail(result.value, id);
      setDetail(opened);
      setFocusRequest(
        intent?.focus === 'document' ? intent.requestId : undefined,
      );
      settleDetailRead(opened, startedUnderRevision);
      setEditing(false);
      setCorrection('idle');
      correctionRetry.current = undefined;
      setMutation('idle');
    } catch {
      if (!request.signal.aborted) setMutation('error');
    } finally {
      source?.removeEventListener('abort', retireSource);
      request.release();
    }
  }
  /**
   * Re-reads the open Document and the loaded rows together after a confirmed
   * or stale Version command. An open correction draft keeps its values and
   * the revision it was started from.
   */
  async function refreshOpenDetail(documentId: string): Promise<void> {
    const request = versionRefresh.beginLatest();
    if (!request) return;
    const recoveryIsCurrent = captureActorRecovery();
    const sequence = reserveListWrite();
    const startedUnderRevision = identityRevision.current;
    try {
      const api = await createAuthenticatedApiClient(identity);
      if (request.signal.aborted) return;
      const [documentResult, documentsResult] = await Promise.all([
        api.request(`/documents/${encodeURIComponent(documentId)}`, {
          companyContextId: companyId,
          signal: request.signal,
        }),
        api.request('/documents', {
          companyContextId: companyId,
          signal: request.signal,
        }),
      ]);
      if (request.signal.aborted) return;
      if (
        documentResult.status === 'unauthorized' ||
        documentsResult.status === 'unauthorized'
      ) {
        if (recoveryIsCurrent()) await identity.rejectSession();
        return;
      }
      if (
        documentResult.status === 'forbidden' ||
        documentResult.status === 'notFound'
      ) {
        publishList(reserveListWrite(), () => ({ status: 'denied' }));
        return;
      }
      if (documentResult.status !== 'ok' || documentsResult.status !== 'ok')
        throw new Error('Refresh failed');
      const refreshed = readVisibleDetail(documentResult.value, documentId);
      const documents = readVisibleDocuments(documentsResult.value);
      setDetail((current) =>
        current?.id === refreshed.id ? refreshed : current,
      );
      settleDetailRead(refreshed, startedUnderRevision);
      publishList(sequence, (current) =>
        current.status === 'ready'
          ? { ...current, documents, identityRevision: startedUnderRevision }
          : current,
      );
    } catch {
      if (!request.signal.aborted) setMutation('error');
    } finally {
      request.release();
    }
  }
  function beginCorrection() {
    if (
      !detail ||
      !canCorrect ||
      !familyAuthority.manageable(detail.type) ||
      detail.correction !== 'allowed' ||
      (documentHas(detail, 'referenceUrl') &&
        detail.version.representation.access !== 'granted')
    )
      return;
    setTitle(detail.title);
    setPurpose(detail.purpose);
    setUrl(
      detail.version.representation?.access === 'granted'
        ? detail.version.representation.url
        : '',
    );
    correctionRevision.current = detail.workingRevision;
    setEditing(true);
    setCorrection('idle');
    correctionRetry.current = undefined;
  }
  async function submitCorrection(event: FormEvent, retryStored = false) {
    event.preventDefault();
    if (
      !companyId ||
      !detail ||
      correction === 'pending' ||
      !familyAuthority.manageable(detail.type)
    )
      return;
    const previous = correctionRetry.current;
    const command = retryStored
      ? previous?.documentId === detail.id && correction === 'uncertain'
        ? previous
        : undefined
      : (() => {
          const payload = JSON.stringify({
            expectedRevision:
              correctionRevision.current ?? detail.workingRevision,
            title,
            purpose,
            ...(familyScreen(detail.type).referenceUrl ? { url } : {}),
          });
          return previous?.documentId === detail.id &&
            previous.payload === payload
            ? previous
            : { documentId: detail.id, payload, key: crypto.randomUUID() };
        })();
    if (!command) return;
    correctionRetry.current = command;
    if (
      !commands.isLive() ||
      commands.isPending() ||
      !identity.loaded ||
      !identity.signedIn ||
      !actor.active
    )
      return;
    detailRead.retire();
    const request = commands.begin();
    if (!request) return;
    setCorrection('pending');
    const recoveryIsCurrent = captureActorRecovery();
    let confirmedOutcome: 'corrected' | 'unchanged' | undefined;
    try {
      const api = await createAuthenticatedApiClient(identity);
      if (request.signal.aborted) return;
      const result = await api.request(
        `/documents/${encodeURIComponent(detail.id)}`,
        {
          method: 'PATCH',
          companyContextId: companyId,
          signal: request.signal,
          headers: {
            'content-type': 'application/json',
            'idempotency-key': command.key,
          },
          body: command.payload,
        },
      );
      if (request.signal.aborted) return;
      if (result.status === 'unauthorized') {
        if (familyScreen(detail.type).deniesOnUnauthorized) {
          setCorrection('denied');
          correctionRetry.current = undefined;
          void handleAuthenticatedAccessRejection({
            result,
            identity,
            companyContextId: companyId,
            signal: request.signal,
            isCurrent: () => !request.signal.aborted && recoveryIsCurrent(),
            onActorRevalidated: onActorRevalidated ?? (() => undefined),
            onCompanyContextRejected:
              onCompanyContextRejected ?? (() => undefined),
            onWorkspaceAccessRejected,
          }).catch(() => undefined);
          return;
        }
        if (recoveryIsCurrent()) await identity.rejectSession();
        return;
      }
      if (result.status === 'forbidden' || result.status === 'notFound') {
        setCorrection('denied');
        setEditing(false);
        correctionRetry.current = undefined;
        return;
      }
      if (result.status === 'conflict') {
        setCorrection('conflict');
        setEditing(false);
        correctionRetry.current = undefined;
        return;
      }
      if (result.status !== 'ok') {
        setCorrection('uncertain');
        return;
      }
      const receipt = readDocumentCorrectionReceipt(result.value);
      if (receipt.documentId !== detail.id)
        throw new Error('Unexpected correction receipt');
      confirmedOutcome = receipt.outcome;
      if (receipt.outcome === 'corrected')
        void Promise.resolve()
          .then(onActivityRecorded)
          .catch(() => undefined);
      const sequence = reserveListWrite();
      const startedUnderRevision = identityRevision.current;
      const [documentResult, documentsResult] = await Promise.all([
        api.request(`/documents/${encodeURIComponent(detail.id)}`, {
          companyContextId: companyId,
          signal: request.signal,
        }),
        api.request('/documents', {
          companyContextId: companyId,
          signal: request.signal,
        }),
      ]);
      if (request.signal.aborted) return;
      if (documentResult.status !== 'ok' || documentsResult.status !== 'ok')
        throw new Error('Reload failed');
      const saved = readVisibleDetail(documentResult.value, detail.id);
      const documents = readVisibleDocuments(documentsResult.value);
      setDetail(saved);
      settleDetailRead(saved, startedUnderRevision);
      publishList(sequence, (current) =>
        current.status === 'ready'
          ? { ...current, documents, identityRevision: startedUnderRevision }
          : current,
      );
      setEditing(false);
      setCorrection(receipt.outcome === 'corrected' ? 'saved' : 'unchanged');
      correctionRetry.current = undefined;
    } catch {
      if (request.signal.aborted) return;
      if (confirmedOutcome === undefined) setCorrection('uncertain');
      else {
        setEditing(false);
        correctionRetry.current = undefined;
        setCorrection(
          confirmedOutcome === 'corrected'
            ? 'saved-refresh-failed'
            : 'unchanged-refresh-failed',
        );
      }
    } finally {
      request.release();
    }
  }
  function publishRegistration({
    saved,
    origin,
  }: {
    saved: WorkingDocumentDetail;
    origin: { filter: DocumentFilter; identityRevision: number };
  }) {
    const startedUnderRevision = origin.identityRevision;
    const submittedFrom = origin.filter;
    saved = withoutProtectedRelation(saved);
    // A registration confirmed after a Client identity change cannot vouch
    // for its derived dossier target. Until a current read replaces it, the
    // confirmed Document offers no dossier navigation and matches no dossier
    // restriction, like any Document without a derived dossier identity.
    const confirmed =
      identityRevision.current === startedUnderRevision
        ? saved
        : { ...saved, clientDossierId: undefined };
    // The confirmed Document opens only in the unchanged view it was
    // submitted from and within its active dossier restriction. A view the
    // member has since moved to is kept, and the confirmation is reported
    // there instead; the confirmed row stays listed either way.
    const view = activeFilter.current;
    if (
      view === submittedFrom &&
      (view.kind !== 'client' ||
        confirmed.clientDossierId === view.clientDossierId)
    ) {
      setDetail(confirmed);
      settleDetailRead(confirmed, startedUnderRevision);
      setMutation('idle');
    } else setMutation('registered');
    // A confirmed row must survive a list read that began before the POST,
    // without making that read stale: it may carry newer Client projections
    // for every existing row. A list started after confirmation retires this
    // overlay and becomes authoritative for the new row as well.
    confirmedRegistrations.current.set(confirmed.id, {
      document: confirmed,
      listSequenceAtConfirmation: startedListWrites.current,
    });
    setState((current) =>
      current.status === 'ready'
        ? {
            ...current,
            documents: includeConfirmedRegistrations(current.documents),
          }
        : current,
    );
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !companyId ||
      !canRegister ||
      !familyAuthority.nativeRegistrable(family) ||
      mutation === 'pending'
    )
      return;
    const payload = registrationPayload;
    const command =
      retry.current?.payload === payload
        ? retry.current
        : { payload, key: crypto.randomUUID() };
    retry.current = command;
    if (
      !commands.isLive() ||
      commands.isPending() ||
      !identity.loaded ||
      !identity.signedIn ||
      !actor.active
    )
      return;
    detailRead.retire();
    const request = commands.begin();
    if (!request) return;
    const startedUnderRevision = identityRevision.current;
    const submittedFrom = activeFilter.current;
    setMutation('pending');
    const recoveryIsCurrent = captureActorRecovery();
    setRegistrationInFlight(request);
    /** Releases a requested Document in the same update as this outcome. */
    const settleRegistration = () =>
      setRegistrationInFlight((current) =>
        current === request ? undefined : current,
      );
    try {
      const api = await createAuthenticatedApiClient(identity);
      if (request.signal.aborted) return;
      const result = await api.request('/documents', {
        method: 'POST',
        companyContextId: companyId,
        signal: request.signal,
        headers: {
          'content-type': 'application/json',
          'idempotency-key': command.key,
        },
        body: payload,
      });
      if (request.signal.aborted) return;
      if (result.status === 'unauthorized') {
        if (familyScreen(family).deniesOnUnauthorized) {
          setMutation('error');
          void handleAuthenticatedAccessRejection({
            result,
            identity,
            companyContextId: companyId,
            signal: request.signal,
            isCurrent: () => !request.signal.aborted && recoveryIsCurrent(),
            onActorRevalidated: onActorRevalidated ?? (() => undefined),
            onCompanyContextRejected:
              onCompanyContextRejected ?? (() => undefined),
            onWorkspaceAccessRejected,
          }).catch(() => undefined);
          return;
        }
        if (recoveryIsCurrent()) await identity.rejectSession();
        return;
      }
      if (result.status === 'forbidden') {
        publishList(reserveListWrite(), () => ({ status: 'denied' }));
        setMutation('idle');
        return;
      }
      if (result.status !== 'ok') throw new Error('Registration failed');
      const saved = readVisibleDetail(result.value);
      retry.current = undefined;
      // The confirmed command retires the draft it was submitted from, so an
      // unchanged resubmission cannot register it again. A draft the member
      // has changed since is newer work and stays, for a command of its own.
      if (currentRegistrationPayload.current === payload) {
        setClientId('');
        setTitle('');
        setPurpose('');
        setUrl('');
      }
      publishRegistration({
        saved,
        origin: {
          filter: submittedFrom,
          identityRevision: startedUnderRevision,
        },
      });
      settleRegistration();
      await onActivityRecorded();
    } catch {
      if (!request.signal.aborted) setMutation('error');
    } finally {
      request.release();
      settleRegistration();
    }
  }
  /**
   * Re-reads the loaded rows through their single owner. The retried read
   * reports its own outcome, so the failure it answers is no longer shown.
   */
  function retryListRead(): void {
    setMutation((current) => (current === 'error' ? 'idle' : current));
    setState((current) =>
      current.status === 'ready'
        ? { ...current, refreshFailedUnder: undefined }
        : current,
    );
    setRevision((value) => value + 1);
  }
  // Derived dossier identities are compared only in rows read under the
  // current Client identity revision. Until such a read lands, a dossier
  // restriction matches none of the kept rows, which stay listed without it.
  const restrictionAwaitsRead =
    filter.kind === 'client' &&
    state.status === 'ready' &&
    state.identityRevision !== clientIdentityRevision;
  const restrictionReadFailed =
    restrictionAwaitsRead &&
    state.refreshFailedUnder === clientIdentityRevision;
  const normalizedFilterQuery =
    filter.kind === 'text' ? documentFilterText(filter.query.trim()) : '';
  const visibleDocuments =
    state.status === 'ready'
      ? state.documents.filter((document) =>
          familyAuthority.readable(document.type),
        )
      : [];
  const DetailRelation = detail && familyScreen(detail.type).Relation;
  const registrationSource = familyScreen(family).source;
  const filteredDocuments =
    state.status === 'ready' && !restrictionAwaitsRead
      ? visibleDocuments.filter((document) =>
          filter.kind === 'client'
            ? document.clientDossierId === filter.clientDossierId
            : normalizedFilterQuery.length === 0 ||
              documentFilterText(document.title).includes(
                normalizedFilterQuery,
              ) ||
              documentFilterText(document.clientDisplayName).includes(
                normalizedFilterQuery,
              ),
        )
      : [];
  function cancelCorrection(): void {
    setEditing(false);
    setCorrection('idle');
    correctionRetry.current = undefined;
  }
  /** A confirmed or stale Version command re-reads the Document, then the Activity Log. */
  async function refreshAfterVersionWork(documentId: string): Promise<void> {
    await refreshOpenDetail(documentId);
    await onActivityRecorded();
  }
  /** The selected source family's registration, owned by this session. */
  function sourceRegistration(registeringCompanyId: string) {
    return {
      actor,
      identity,
      companyId: registeringCompanyId,
      onBusyChange: setReceivedBusy,
      onAccessRejected: async (signal, isCurrent) => {
        await handleAuthenticatedAccessRejection({
          result: { status: 'forbidden' },
          identity,
          companyContextId: registeringCompanyId,
          signal,
          ...(isCurrent ? { isCurrent } : {}),
          onActorRevalidated: onActorRevalidated ?? (() => undefined),
          onCompanyContextRejected:
            onCompanyContextRejected ?? (() => undefined),
          onWorkspaceAccessRejected:
            onWorkspaceAccessRejected ?? (() => undefined),
        });
      },
      onStarted: () => {
        receivedRegistrationOrigin.current = {
          filter: activeFilter.current,
          identityRevision: identityRevision.current,
        };
      },
      onRegistered: (saved) => {
        const origin = receivedRegistrationOrigin.current;
        if (!origin)
          throw new Error('Missing received source registration origin');
        if (!isWorkspaceDocument(saved))
          throw new Error('Unexpected Document family');
        publishRegistration({ saved, origin });
        void Promise.resolve()
          .then(onActivityRecorded)
          .catch(() => undefined);
      },
    } satisfies SourceRegistrationProps;
  }
  return {
    copy,
    familyCopies,
    paymentCopy,
    state,
    filter,
    setFilter,
    detail,
    setDetail,
    detailHeading,
    family,
    setFamily,
    clientId,
    setClientId,
    title,
    setTitle,
    purpose,
    setPurpose,
    url,
    setUrl,
    mutation,
    editing,
    correction,
    staleDossier,
    heldRequest,
    receivedBusy,
    versionWorkProtected,
    setVersionWorkProtected,
    protectedWorkActive,
    hostProtected,
    companyId,
    canRegister,
    canCorrect,
    canReadProjects,
    familyAuthority,
    familyCaptures,
    visibleDocuments,
    filteredDocuments,
    restrictionAwaitsRead,
    restrictionReadFailed,
    DetailRelation,
    registrationSource,
    open,
    submit,
    submitCorrection,
    beginCorrection,
    cancelCorrection,
    retryListRead,
    refreshAfterVersionWork,
    sourceRegistration,
  };
}

/** The current interface's rendering of one Document session. */
function DocumentSession(props: DocumentWorkspaceProps) {
  const {
    actor,
    identity,
    onOpenClientDossier,
    onOpenProject,
    onCompanyContextRejected,
    onActorRevalidated,
    onWorkspaceAccessRejected,
    onSelectPaymentEvidence,
  } = props;
  const {
    copy,
    familyCopies,
    paymentCopy,
    state,
    filter,
    setFilter,
    detail,
    setDetail,
    detailHeading,
    family,
    setFamily,
    clientId,
    setClientId,
    title,
    setTitle,
    purpose,
    setPurpose,
    url,
    setUrl,
    mutation,
    editing,
    correction,
    staleDossier,
    heldRequest,
    receivedBusy,
    versionWorkProtected,
    setVersionWorkProtected,
    protectedWorkActive,
    hostProtected,
    companyId,
    canRegister,
    canCorrect,
    canReadProjects,
    familyAuthority,
    familyCaptures,
    visibleDocuments,
    filteredDocuments,
    restrictionAwaitsRead,
    restrictionReadFailed,
    DetailRelation,
    registrationSource,
    open,
    submit,
    submitCorrection,
    beginCorrection,
    cancelCorrection,
    retryListRead,
    refreshAfterVersionWork,
    sourceRegistration,
  } = useDocumentSession(props);
  return (
    <section
      id="documents"
      tabIndex={-1}
      className="working-documents working-documents--prisme"
      aria-label={copy.title}
    >
      <header className="working-documents-heading">
        <p className="prisme-eyebrow">{copy.eyebrow}</p>
        <h2>{copy.title}</h2>
        <p>{actor.activeCompany?.displayName}</p>
      </header>
      {onSelectPaymentEvidence && (
        <button
          type="button"
          disabled={hostProtected}
          onClick={() => onSelectPaymentEvidence()}
        >
          {paymentCopy('title')}
        </button>
      )}
      <p className="working-documents-warning">
        {familyScreen(detail?.type ?? family).warning(familyCopies) ??
          (detail?.version.status === 'official'
            ? copy.officialWarning
            : copy.warning)}
      </p>
      {state.status === 'loading' && <p role="status">{copy.loading}</p>}
      {state.status === 'denied' && <p role="alert">{copy.denied}</p>}
      {state.status === 'error' && (
        <>
          <p role="alert">{copy.error}</p>
          <button onClick={retryListRead}>{copy.retry}</button>
        </>
      )}
      {state.status === 'ready' && (
        <>
          {visibleDocuments.length > 0 && (
            <label className="working-document-filter">
              {copy.filterLabel}
              <input
                type="search"
                disabled={receivedBusy}
                value={
                  filter.kind === 'client' ? filter.displayName : filter.query
                }
                placeholder={copy.filterPlaceholder}
                onChange={(event) =>
                  setFilter({ kind: 'text', query: event.target.value })
                }
              />
            </label>
          )}
          {detail ? (
            <article className="working-document-detail">
              {editing ? (
                <form
                  className="working-document-correction"
                  onSubmit={(event) => void submitCorrection(event)}
                >
                  <label>
                    {copy.titleLabel}
                    <input
                      required
                      maxLength={200}
                      disabled={
                        correction === 'pending' || correction === 'uncertain'
                      }
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                    />
                  </label>
                  <label>
                    {copy.purpose}
                    <textarea
                      required
                      maxLength={2000}
                      disabled={
                        correction === 'pending' || correction === 'uncertain'
                      }
                      value={purpose}
                      onChange={(event) => setPurpose(event.target.value)}
                    />
                  </label>
                  {familyScreen(detail.type).referenceUrl && (
                    <label>
                      {copy.url}
                      <input
                        required
                        type="url"
                        disabled={
                          correction === 'pending' || correction === 'uncertain'
                        }
                        value={url}
                        onChange={(event) => setUrl(event.target.value)}
                      />
                    </label>
                  )}
                  <button
                    className="prisme-primary-action"
                    disabled={
                      correction === 'pending' || correction === 'uncertain'
                    }
                  >
                    {copy.save}
                  </button>
                  <button
                    type="button"
                    disabled={correction === 'pending'}
                    onClick={cancelCorrection}
                  >
                    {copy.cancel}
                  </button>
                </form>
              ) : (
                <>
                  <h3 ref={detailHeading} tabIndex={-1}>
                    {detail.title}
                  </h3>
                  <p>
                    {familyScreen(detail.type).status(
                      familyCopies,
                      detail.version.status,
                    )}
                  </p>
                  <p>{detail.clientDisplayName}</p>
                  {detail.clientDossierId &&
                    onOpenClientDossier &&
                    staleDossier?.documentId !== detail.id && (
                      <ClientDossierButton
                        clientDossierId={detail.clientDossierId}
                        onOpen={onOpenClientDossier}
                      />
                    )}
                  <p>{detail.purpose}</p>
                </>
              )}
              {documentHas(detail, 'showsRegistrationTime') && (
                <RegistrationTime registeredAt={detail.createdAt} />
              )}
              {DetailRelation && (
                <DetailRelation
                  key={familyAuthority.ownerKey('relation', detail.type)}
                  actor={actor}
                  identity={identity}
                  documentId={detail.id}
                  onActorRevalidated={onActorRevalidated}
                  onCompanyContextRejected={onCompanyContextRejected}
                  onWorkspaceAccessRejected={onWorkspaceAccessRejected}
                />
              )}
              {documentHas(detail, 'projectLinkable') &&
                canReadProjects &&
                detail.projectAssociation && (
                  <ProjectAssociation
                    association={detail.projectAssociation}
                    onOpenProject={onOpenProject}
                  />
                )}
              {!editing &&
              detail.version.representation?.access === 'granted' ? (
                <a
                  href={detail.version.representation.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {copy.open}
                </a>
              ) : !editing && familyScreen(detail.type).referenceUrl ? (
                <p>{copy.referenceDenied}</p>
              ) : null}
              {!editing &&
                canCorrect &&
                familyAuthority.manageable(detail.type) &&
                correction !== 'conflict' &&
                detail.correction === 'allowed' &&
                (!documentHas(detail, 'referenceUrl') ||
                  detail.version.representation.access === 'granted') && (
                  <button
                    className="prisme-primary-action"
                    onClick={beginCorrection}
                  >
                    {copy.edit}
                  </button>
                )}
              {!editing && (
                <button onClick={() => setDetail(undefined)}>
                  {copy.back}
                </button>
              )}
              {correction === 'pending' && <p role="status">{copy.saving}</p>}
              {(correction === 'saved' ||
                correction === 'saved-refresh-failed') && (
                <p role="status">{copy.saved}</p>
              )}
              {(correction === 'unchanged' ||
                correction === 'unchanged-refresh-failed') && (
                <p role="status">{copy.unchanged}</p>
              )}
              {(correction === 'saved-refresh-failed' ||
                correction === 'unchanged-refresh-failed') && (
                <>
                  <p role="alert">{copy.confirmedRefreshFailed}</p>
                  <button onClick={() => void open(detail.id)}>
                    {copy.reload}
                  </button>
                </>
              )}
              {correction === 'denied' && (
                <p role="alert">{copy.correctionDenied}</p>
              )}
              {correction === 'conflict' && (
                <>
                  <p role="alert">{copy.conflict}</p>
                  <button onClick={() => void open(detail.id)}>
                    {copy.reload}
                  </button>
                </>
              )}
              {correction === 'uncertain' && (
                <>
                  <p role="alert">{copy.uncertain}</p>
                  <button
                    onClick={(event) => void submitCorrection(event, true)}
                  >
                    {copy.retryCorrection}
                  </button>
                </>
              )}
              {heldRequest && protectedWorkActive && (
                <p role="status">
                  {versionWorkProtected
                    ? copy.requestedDocumentWorkHeld
                    : copy.requestedDocumentHeld}
                </p>
              )}
              <DocumentVersions
                key={familyAuthority.ownerKey('versions', detail.type)}
                actor={actor}
                identity={identity}
                documentId={detail.id}
                documentType={detail.type}
                workingRevision={detail.workingRevision}
                onProtectedWorkChange={setVersionWorkProtected}
                onRefresh={() => refreshAfterVersionWork(detail.id)}
                onCompanyContextRejected={onCompanyContextRejected}
                onActorRevalidated={onActorRevalidated}
                onWorkspaceAccessRejected={onWorkspaceAccessRejected}
              />
              <DocumentCorrectionHistory
                key={familyAuthority.ownerKey('corrections', detail.type)}
                actor={actor}
                identity={identity}
                documentId={detail.id}
                documentType={detail.type}
                workingRevision={detail.workingRevision}
              />
            </article>
          ) : (
            <>
              {restrictionReadFailed ? (
                <button onClick={retryListRead}>{copy.retry}</button>
              ) : restrictionAwaitsRead ? (
                <p role="status">{copy.loading}</p>
              ) : (
                visibleDocuments.length > 0 &&
                filteredDocuments.length === 0 && (
                  <p role="status">{copy.noMatches}</p>
                )
              )}
              <ul className="working-document-list">
                {filteredDocuments.map((document) => (
                  <li key={document.id}>
                    <button
                      onClick={() => void open(document.id)}
                      disabled={mutation === 'pending' || receivedBusy}
                    >
                      {document.title}
                    </button>{' '}
                    — {document.clientDisplayName}
                    {documentHas(document, 'showsRegistrationTime') && (
                      <RegistrationTime registeredAt={document.createdAt} />
                    )}
                  </li>
                ))}
              </ul>
              {visibleDocuments.length === 0 && !restrictionAwaitsRead && (
                <p>{copy.empty}</p>
              )}
              {canRegister && (
                <>
                  {familyAuthority.offersFamilyChoice && (
                    <>
                      <label htmlFor="document-family">
                        {familyCopies.mission.t('family')}
                      </label>
                      <Select
                        id="document-family"
                        value={family}
                        disabled={receivedBusy || mutation === 'pending'}
                        options={WORKSPACE_FAMILIES.filter((type) =>
                          familyAuthority.selectable(type),
                        ).map((type) => ({
                          value: type,
                          label: familyScreen(type).label(familyCopies),
                        }))}
                        onValueChange={(value) => {
                          if (!receivedBusy && isWorkspaceFamily(value))
                            setFamily(value);
                        }}
                      />
                    </>
                  )}
                  {registrationSource ? (
                    familyAuthority.sourceSelectable(family) && companyId ? (
                      <Fragment
                        key={JSON.stringify([
                          familyCaptures[family],
                          registrationSource.authority(actor),
                        ])}
                      >
                        {registrationSource.render(
                          sourceRegistration(companyId),
                        )}
                      </Fragment>
                    ) : (
                      <p>{registrationSource.denied(familyCopies)}</p>
                    )
                  ) : (
                    <form
                      className="working-document-registration"
                      onSubmit={(event) => void submit(event)}
                    >
                      <label htmlFor="document-client">{copy.client}</label>
                      <Select
                        id="document-client"
                        required
                        value={clientId}
                        placeholder={copy.selectClient}
                        options={state.clients.map((client) => ({
                          value: client.id,
                          label: client.displayName,
                        }))}
                        onValueChange={setClientId}
                      />
                      <label>
                        {copy.titleLabel}
                        <input
                          required
                          maxLength={200}
                          value={title}
                          onChange={(event) => setTitle(event.target.value)}
                        />
                      </label>
                      <label>
                        {copy.purpose}
                        <textarea
                          required
                          maxLength={2000}
                          value={purpose}
                          onChange={(event) => setPurpose(event.target.value)}
                        />
                      </label>
                      {familyScreen(family).referenceUrl && (
                        <label>
                          {copy.url}
                          <input
                            required
                            type="url"
                            value={url}
                            onChange={(event) => setUrl(event.target.value)}
                          />
                        </label>
                      )}
                      <button
                        className="prisme-primary-action"
                        disabled={mutation === 'pending' || receivedBusy}
                      >
                        {copy.register}
                      </button>
                    </form>
                  )}
                </>
              )}
            </>
          )}
          {(mutation === 'error' || restrictionReadFailed) && (
            <p role="alert">{copy.error}</p>
          )}
          {mutation === 'registered' && <p role="status">{copy.registered}</p>}
        </>
      )}
    </section>
  );
}
function ClientDossierButton({
  clientDossierId,
  onOpen,
}: {
  clientDossierId: string;
  onOpen: (clientDossierId: string) => void;
}) {
  const copy = useDocumentsCopy();
  return (
    <button type="button" onClick={() => onOpen(clientDossierId)}>
      {copy.openDossier}
    </button>
  );
}
/**
 * The server-established moment this reference entered the registry. It never
 * describes the external content, its acceptance as evidence or certification.
 */
function RegistrationTime({ registeredAt }: { registeredAt: string }) {
  const copy = useDocumentsCopy();
  return (
    <dl className="working-document-registration-time">
      <dt>{copy.registrationTime}</dt>
      <dd>
        <time dateTime={registeredAt}>
          {formatApplicationDateTime(registeredAt)}
        </time>
      </dd>
    </dl>
  );
}
/**
 * The preparatory Project this reference is organized in, as working-material
 * organization only. It never states acceptance as evidence or start approval.
 * A linked Project is opened by its stable id; its title here is never reused.
 */
function ProjectAssociation({
  association,
  onOpenProject,
}: {
  association: DocumentProjectAssociation;
  onOpenProject?: (projectId: string) => void;
}) {
  const copy = useDocumentsCopy();
  return (
    <>
      <dl className="working-document-project">
        <dt>{copy.project}</dt>
        <dd>{projectAssociationLabel(association, copy.notLinkedToProject)}</dd>
      </dl>
      {association.state === 'linked' && onOpenProject && (
        <OpenProjectButton
          projectId={association.project.id}
          onOpen={onOpenProject}
        />
      )}
    </>
  );
}
function OpenProjectButton({
  projectId,
  onOpen,
}: {
  projectId: string;
  onOpen: (projectId: string) => void;
}) {
  const copy = useDocumentsCopy();
  return (
    <button type="button" onClick={() => onOpen(projectId)}>
      {copy.openProject}
    </button>
  );
}
function projectAssociationLabel(
  association: DocumentProjectAssociation,
  notLinkedToProject: string,
): string {
  switch (association.state) {
    case 'linked':
      return association.project.title;
    case 'unlinked':
      return notLinkedToProject;
    default: {
      const exhaustive: never = association;
      return exhaustive;
    }
  }
}
