import { useEffect, useState } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { useAuthorityLifetime } from '../../access/use-authority-lifetime';
import { createAuthenticatedApiClient } from '../../api/authenticated-api-client';
import {
  useActorObservation,
  useRequestLifetime,
} from '../../api/use-actor-requests';
import { useScopedOperationGroup } from '../../api/use-scoped-operation';
import { useDocumentsCopy } from '../../documents/documents.copy';
import { ProjectDocuments } from '../../project/ProjectDocuments';
import { isProject, type ProjectView } from '../../project/project-directory';
import { Select } from '../../presentation/Select';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityField } from '../components/ClarityField';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useClarityDocumentsCopy } from './clarity-documents.copy';

type Projects =
  | { kind: 'loading' | 'error' | 'denied' }
  | { kind: 'ready'; projects: ProjectView[] };

/**
 * The working Documents of one chosen Project, reached from the Documents
 * register: the existing Project association panel associates eligible
 * Documents, opens them and removes them. The Project list is the active
 * Company's, read fresh each time the panel opens; NestJS decides every
 * association.
 */
export function ClarityProjectDocuments({
  actor,
  identity,
  fromDocument = false,
  onActivityRecorded,
  onOpenDocument,
  onClose,
}: Readonly<{
  actor: ActorContext;
  identity: BrowserIdentity;
  fromDocument?: boolean;
  onActivityRecorded?: () => void | Promise<void>;
  onOpenDocument: (documentId: string) => void;
  onClose: () => void;
}>) {
  const copy = useDocumentsCopy();
  const clarity = useClarityDocumentsCopy();
  const [projects, setProjects] = useState<Projects>({ kind: 'loading' });
  const [projectId, setProjectId] = useState('');
  const [generation, setGeneration] = useState(0);
  const lifetime = String(useRequestLifetime(identity, String(generation)));
  const reads = useScopedOperationGroup(lifetime);
  const captureRecovery = useAuthorityLifetime(
    String(useActorObservation(actor)),
    identity,
  );
  const companyId = actor.activeCompany?.id;

  useEffect(() => {
    if (!companyId) {
      setProjects({ kind: 'denied' });
      return;
    }
    const request = reads.beginLatest();
    if (!request) return;
    const { signal } = request;
    const canRejectSession = captureRecovery();
    setProjects({ kind: 'loading' });
    void (async () => {
      try {
        const api = await createAuthenticatedApiClient(identity);
        if (signal.aborted) return;
        const result = await api.request('/projects', {
          companyContextId: companyId,
          signal,
        });
        if (signal.aborted) return;
        if (result.status === 'unauthorized') {
          setProjects({ kind: 'denied' });
          if (canRejectSession()) await identity.rejectSession();
          return;
        }
        if (result.status === 'forbidden' || result.status === 'notFound') {
          setProjects({ kind: 'denied' });
          return;
        }
        if (
          result.status !== 'ok' ||
          !Array.isArray(result.value) ||
          !result.value.every(isProject)
        )
          throw new Error('Project list unavailable.');
        setProjects({
          kind: 'ready',
          projects: result.value.filter(
            (project) => project.companyId === companyId,
          ),
        });
      } catch {
        if (!signal.aborted) setProjects({ kind: 'error' });
      } finally {
        request.release();
      }
    })();
    return request.retire;
    // The Documents session remounts this panel for another Company or member.
  }, [identity, companyId, generation]);

  const chosen =
    projects.kind === 'ready'
      ? projects.projects.find((project) => project.id === projectId)
      : undefined;
  return (
    <ClaritySidePanel
      title={fromDocument ? clarity.associateProject : clarity.projectsAction}
      description={fromDocument ? undefined : clarity.projectsDescription}
      onClose={onClose}
    >
      <div className="clarity-document-stack">
        {projects.kind === 'loading' && (
          <ClarityLoadingState label={clarity.projectsLoading} />
        )}
        {projects.kind === 'denied' && (
          <ClarityErrorState title={clarity.projectsDenied} />
        )}
        {projects.kind === 'error' && (
          <ClarityErrorState
            title={clarity.projectsError}
            action={
              <ClarityButton
                onClick={() => setGeneration((value) => value + 1)}
              >
                {copy.retry}
              </ClarityButton>
            }
          />
        )}
        {projects.kind === 'ready' && projects.projects.length === 0 && (
          <ClarityEmptyState title={clarity.projectsEmpty} />
        )}
        {projects.kind === 'ready' && projects.projects.length > 0 && (
          <ClarityField label={clarity.projectChoice}>
            {(control) => (
              <Select
                id={control.id}
                describedBy={control['aria-describedby']}
                value={projectId}
                placeholder={clarity.projectChoicePlaceholder}
                options={projects.projects.map((project) => ({
                  value: project.id,
                  label: `${project.title} — ${project.clientDisplayName}`,
                }))}
                onValueChange={setProjectId}
              />
            )}
          </ClarityField>
        )}
        {chosen && (
          <div className="clarity-document-legacy">
            <ProjectDocuments
              key={chosen.id}
              actor={actor}
              identity={identity}
              projectId={chosen.id}
              projectStatus={chosen.status}
              onActivityRecorded={onActivityRecorded}
              onOpenDocument={onOpenDocument}
            />
          </div>
        )}
      </div>
    </ClaritySidePanel>
  );
}
