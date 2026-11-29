import { withCompanyGrants } from '../../access/company-grants.test-fixture';
import { currentOverview } from '../../mission-plan/current-work.fixture';
import { pilotSourceFixture } from '../../project/project-pilot-plan.test-fixtures';
import {
  createClarityMissionsApi,
  missionsActor,
  missionsClients,
  missionsMembers,
  missionsSeededProjects,
  type FakeReply,
  type FakeRequest,
} from './clarity-missions.test-fixture';

const id = (number: number) =>
  `92000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const projectId = missionsSeededProjects.certification;
const clientId = missionsClients[0].id;
const date = '2026-11-26T09:15:00.000Z';
const caseId = id(20);
const evidenceId = id(21);
const original = '%PDF-1.7\nFictional workshop record\n%%EOF';
// The SHA-256 of the original bytes; the browser verifies it before saving.
const originalSha256 =
  'cc3b984e9f05f371b212a4a2b40472a70239df039f4cd83d1246ccedfc9bd2a3';
const source = {
  documentId: id(22),
  versionId: id(23),
  representationId: id(24),
  versionNumber: 1,
  sourceTitle: 'Workshop inspection notes',
};
export const missionWorkProject = 'Fictional ISO 9001 certification support';
export const missionWorkActivity = pilotSourceFixture.activities[0];
export const missionWorkSource = source.sourceTitle;
export const missionWorkTask = 'Review the workshop records';

type Reply = FakeReply & { text?: string; contentType?: string };
const json = (value: unknown, status = 200): Reply => ({ status, json: value });
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Expected a fixture record');
  return Object.fromEntries(Object.entries(value));
}

export function createMissionWorkApi() {
  const baseActor = missionsActor();
  if (!baseActor.activeCompany) throw new Error('Expected a Company fixture');
  const actor = {
    ...baseActor,
    activeCompany: {
      ...baseActor.activeCompany,
      workingEvidenceContextCapture: `working-evidence-context.v1.${'a'.repeat(64)}`,
      workingEvidenceClientReadCapture: `working-evidence-client-read.v1.${'b'.repeat(64)}`,
      grants: withCompanyGrants(
        baseActor.activeCompany.grants,
        {
          bundle: 'company_project_template_user',
          version: 'v2',
          assignmentId: id(1),
        },
        {
          bundle: 'company_document_registrar',
          version: 'v3',
          assignmentId: id(2),
        },
        {
          bundle: 'company_document_content_reader',
          version: 'v1',
          assignmentId: id(3),
        },
        {
          bundle: 'company_received_audit_source_access',
          version: 'v1',
          assignmentId: id(4),
        },
        {
          bundle: 'company_mission_deliverable_access',
          version: 'v1',
          assignmentId: id(5),
        },
        {
          bundle: 'company_working_evidence_case_recorder',
          version: 'v1',
          assignmentId: id(6),
        },
        {
          bundle: 'company_mission_applicability_coordinator',
          version: 'v1',
          assignmentId: id(7),
        },
        {
          bundle: 'company_mission_applicability_approver',
          version: 'v1',
          assignmentId: id(8),
        },
        {
          bundle: 'company_mission_result_reviewer',
          version: 'v1',
          assignmentId: id(9),
        },
      ),
    },
  };
  const base = createClarityMissionsApi({ actor });
  const project = base.projects.find(({ row }) => row.id === projectId);
  if (!project) throw new Error('Expected the active fixture Project');
  const [firstTask, secondTask] = project.tasks;
  if (!firstTask || !secondTask) throw new Error('Expected copied Tasks');
  const attribution = {
    internalUserId: actor.internalUserId,
    workspaceMembershipId: actor.workspaceMembershipId,
    displayName: actor.displayName,
  };
  const completedTask = {
    ...firstTask,
    title: missionWorkTask,
    status: 'done',
    assignee: missionsMembers[0],
    dueDate: '2026-11-26',
    completion: { actor: attribution, occurredAt: date },
  };
  project.tasks[0] = completedTask;
  project.tasks[1] = {
    ...secondTask,
    assignee: missionsMembers[1],
    dueDate: '2026-12-10',
  };
  const activities = pilotSourceFixture.activities.map((activity, index) => {
    const task = project.tasks[index];
    if (!task) throw new Error('Expected a mapped fixture Task');
    return {
      ...activity,
      taskId: task.id,
      task: {
        id: task.id,
        title: task.title,
        status: task.status,
        version: task.version,
      },
      result: { kind: 'available', current: null },
    };
  });
  const first = activities[0];
  if (!first) throw new Error('Expected a fixture activity');
  const planSource = {
    templateKey: pilotSourceFixture.templateKey,
    version: 1,
    title: pilotSourceFixture.title,
  };
  const clarification = {
    state: 'BUSINESS_CLARIFICATION_PENDING',
    questionId: 'MISSION-CLOSE-01',
  };
  const projection = {
    source: planSource,
    project: project.row,
    mutable: true,
  };
  const facts: Array<ReturnType<typeof applicabilityFact>> = [];
  function applicabilityFact(
    intent: Record<string, unknown>,
    activity: typeof first,
    chain: {
      revision: number;
      predecessorId: string | null;
      activityPredecessorId: string | null;
    },
  ) {
    const kind =
      intent.action === 'PROPOSE'
        ? 'PROPOSED'
        : intent.action === 'CORRECT_PROPOSAL'
          ? 'PROPOSAL_CORRECTED'
          : intent.action === 'RESTORE'
            ? 'RESTORED'
            : intent.outcome === 'APPROVE'
              ? 'APPROVED'
              : 'REJECTED';
    return {
      id: id(99 + chain.revision),
      ...chain,
      kind,
      activityKey: activity.key,
      source: {
        ...planSource,
        title: activity.title,
        activity: activity.activity,
        intendedResult: activity.intendedResult,
      },
      intent,
      observedTask: activity.task,
      observedResult: null,
      observedResultRevision: 0,
      observedLifecycleRevision: 1,
      actor: attribution,
      capture: { assignmentId: id(7), permissionSetVersion: 'v1' },
      occurredAt: date,
    };
  }
  let judgment: ReturnType<typeof reviewJudgment> | null = null;
  function reviewJudgment(body: unknown) {
    const { basis, outcome, items } = record(body);
    const item = record(Array.isArray(items) ? items[0] : undefined);
    return {
      id: id(40),
      batchId: id(41),
      reviewRevision: 1,
      predecessorId: null,
      outcome,
      basis,
      occurredAt: date,
      actor: attribution,
      observedTask: first.task,
      observedResultRevision: item.expectedResultRevision,
      evidence: item.evidence,
    };
  }
  function evidenceRevision(
    body: unknown,
    number: number,
    previousRevisionId: string | null,
  ) {
    const command = record(body);
    const values = record(command.values);
    const support = record(
      Array.isArray(values.supports) ? values.supports[0] : undefined,
    );
    return {
      format: 'WORKING_EVIDENCE_CASE_REVISION/1',
      caseId,
      revisionId: id(30 + number),
      revisionNumber: number,
      previousRevisionId,
      action: number === 1 ? 'RECORD' : 'CORRECT',
      recordedAt: date,
      actor: {
        membershipId: actor.workspaceMembershipId,
        displayName: actor.displayName,
      },
      reason: command.reason ?? null,
      title: values.title,
      declaredContext: values.declaredContext,
      process: values.process,
      statement: values.statement,
      observationNote: values.observationNote,
      evidence: {
        state: 'visible',
        supports: [
          {
            ...source,
            evidenceId,
            sourcePurpose: 'Received audit source',
            filename: 'inspection.pdf',
            mediaType: 'application/pdf',
            sizeBytes: new TextEncoder().encode(original).length,
            sha256: originalSha256,
            locator: support.locator,
            supportNote: support.supportNote,
          },
        ],
      },
    };
  }
  const revisions: Array<ReturnType<typeof evidenceRevision>> = [];
  const writes: Array<{ path: string; body: unknown }> = [];
  const downloads: string[] = [];
  const overview = currentOverview(1).overview;
  const currentWork = {
    ...overview,
    workspaceId: actor.workspaceId,
    companyId: actor.activeCompany.id,
    project: { id: projectId, clientAccountId: clientId, status: 'active' },
    plan: {
      projectId,
      version: {
        ...overview.plan.version,
        workspaceId: actor.workspaceId,
        companyId: actor.activeCompany.id,
        title: 'Workshop audit plan',
      },
      tasks: overview.plan.tasks.map((task) => ({
        ...task,
        taskId: first.taskId,
      })),
    },
    activities: overview.activities.map((row) => ({
      ...row,
      task: completedTask,
    })),
  };

  function reply(request: FakeRequest): Reply {
    const path = request.url.pathname.slice('/api'.length);
    const relative = path.replace(`/projects/${projectId}/`, '');
    const latestRevision = revisions.at(-1);
    if (request.method === 'POST') {
      writes.push({ path, body: request.body });
      if (relative === 'mission-applicability') {
        const command = record(request.body);
        const activity = activities.find(
          (row) => row.taskId === command.taskId,
        );
        if (!activity) return { status: 400 };
        const fact = applicabilityFact(command, activity, {
          revision: facts.length + 1,
          predecessorId: facts.at(-1)?.id ?? null,
          activityPredecessorId:
            facts.filter((fact) => fact.activityKey === activity.key).at(-1)
              ?.id ?? null,
        });
        facts.push(fact);
        return json(
          {
            projectId,
            action: 'recorded',
            factId: fact.id,
            applicabilityRevision: fact.revision,
          },
          201,
        );
      }
      if (relative === 'mission-result-reviews') {
        judgment = reviewJudgment(request.body);
        return json(
          {
            projectId,
            action: 'recorded',
            batchId: judgment.batchId,
            reviewRevision: 1,
          },
          201,
        );
      }
      if (
        relative === 'working-evidence-cases' ||
        path === `/working-evidence-cases/${caseId}/corrections`
      ) {
        const revision = evidenceRevision(
          request.body,
          revisions.length + 1,
          latestRevision?.revisionId ?? null,
        );
        revisions.push(revision);
        return json(
          {
            format: 'WORKING_EVIDENCE_CASE_RECEIPT/1',
            commandId: record(request.body).commandId,
            caseId,
            revisionId: revision.revisionId,
            revisionNumber: revision.revisionNumber,
            action: revision.action,
            recordedAt: date,
          },
          201,
        );
      }
    }
    switch (relative) {
      case 'mission-plan/current-work':
        return json({ overview: currentWork });
      case 'mission-readiness':
        return json({
          assessment: {
            ...projection,
            kind: 'DIAGNOSTIC_ONLY',
            clarification,
            activities: activities.map((row) => ({
              ...row,
              state:
                row.task.status === 'done'
                  ? 'RESULT_NOT_RECORDED'
                  : 'WORK_OPEN',
            })),
          },
        });
      case 'mission-applicability':
        return json({
          applicability: {
            ...projection,
            kind: 'available',
            clarification,
            revision: facts.length,
            project: { ...projection.project, lifecycleRevision: 1 },
            lifecycleRevision: 1,
            activities: activities.map((row) => {
              const history = facts.filter(
                (fact) => fact.activityKey === row.key,
              );
              const lastProposal =
                history
                  .filter(
                    (fact) =>
                      fact.kind === 'PROPOSED' ||
                      fact.kind === 'PROPOSAL_CORRECTED',
                  )
                  .at(-1) ?? null;
              const lastDecision =
                history
                  .filter(
                    (fact) =>
                      fact.kind === 'APPROVED' || fact.kind === 'REJECTED',
                  )
                  .at(-1) ?? null;
              const lastRestoration =
                history.filter((fact) => fact.kind === 'RESTORED').at(-1) ??
                null;
              const activeApproval =
                lastDecision?.kind === 'APPROVED' &&
                lastDecision.revision > (lastRestoration?.revision ?? 0)
                  ? lastDecision
                  : null;
              return {
                ...row,
                applicability: activeApproval
                  ? 'EXCLUDED_BY_APPROVER'
                  : 'REQUIRED',
                lastProposal,
                lastDecision,
                lastRestoration,
                activeApproval,
                pendingProposal:
                  lastProposal &&
                  lastProposal.revision > (lastDecision?.revision ?? 0)
                    ? lastProposal
                    : null,
              };
            }),
          },
        });
      case 'mission-applicability/history':
        return json({
          history: {
            kind: 'available',
            facts: [...facts].reverse(),
            hasMore: false,
            nextBeforeRevision: null,
          },
        });
      case 'mission-result-reviews':
        return json({
          review: {
            ...projection,
            kind: 'available',
            revision: judgment ? 1 : 0,
            activities: activities.map((row) => ({
              ...row,
              latest:
                judgment && row.taskId === first.taskId
                  ? { ...judgment, current: true }
                  : null,
            })),
          },
        });
      case 'mission-result-reviews/history':
        return json({
          history: {
            kind: 'available',
            batches: judgment
              ? [
                  {
                    id: judgment.batchId,
                    reviewRevision: 1,
                    outcome: judgment.outcome,
                    basis: judgment.basis,
                    items: [judgment],
                  },
                ]
              : [],
            hasMore: false,
            nextBeforeRevision: null,
          },
        });
      case 'working-evidence-sources':
        return json({
          format: 'WORKING_EVIDENCE_CASE_SOURCE_PAGE/1',
          items: [source],
          nextCursor: null,
        });
      case 'working-evidence-cases':
        return json({
          format: 'WORKING_EVIDENCE_CASE_PAGE/1',
          items: latestRevision ? [latestRevision] : [],
          nextCursor: null,
        });
    }
    const evidencePath = `/working-evidence-cases/${caseId}`;
    if (path === evidencePath && latestRevision)
      return json({
        format: 'WORKING_EVIDENCE_CASE/1',
        caseId,
        projectId,
        originalClientId: clientId,
        current: latestRevision,
      });
    if (path === `${evidencePath}/revisions`)
      return json({
        format: 'WORKING_EVIDENCE_CASE_HISTORY/1',
        items: [...revisions].reverse(),
        nextCursor: null,
      });
    for (const revision of revisions) {
      const root = `${evidencePath}/revisions/${revision.revisionId}`;
      if (path === root) return json(revision);
      if (path === `${root}/evidence/${evidenceId}`) {
        downloads.push(path);
        return { status: 200, text: original, contentType: 'application/pdf' };
      }
      if (path === `${root}/statement`) {
        downloads.push(path);
        return {
          status: 200,
          contentType: 'text/html',
          text: `<!doctype html><p>Workshop inspection</p><a href="/#working-evidence/${caseId}/${revision.revisionId}/${evidenceId}">Workshop citation</a>`,
        };
      }
      if (path === `${root}/annex`) {
        downloads.push(path);
        return {
          status: 200,
          text: 'PK fixture annex',
          contentType: 'application/zip',
        };
      }
    }
    return base.reply(request);
  }
  return { reply, writes, downloads };
}
