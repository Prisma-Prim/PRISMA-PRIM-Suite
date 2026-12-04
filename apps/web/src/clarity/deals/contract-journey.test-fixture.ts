import { withCompanyGrants } from '../../access/company-grants.test-fixture';
import {
  cataloguePage,
  source,
  userRequest,
} from '../../mission-plan/mission-plan.fixture';
import {
  contractLocaleAcceptedOffer,
  contractLocaleActor,
  contractLocaleChecksum,
  contractLocaleIds as ids,
  contractLocalePath as base,
  contractLocaleRecord,
  contractLocaleRequest,
  readContractLocaleFixture,
} from '../../test/contract-localization-fixture';
import { contractQualityRun } from '../../test/contract-quality-localization-fixture';
import { dealDetailFor, dealSummaryFor } from '../../test/deal-responses';

/** Fictional, stateful HTTP boundary for the Contract and Delivery journey. */
export function createContractJourneyApi(
  initial: 'offer' | 'signed' = 'offer',
) {
  const startsSigned = initial === 'signed';
  let created = startsSigned;
  let checked = startsSigned;
  let approved = startsSigned;
  let signed = startsSigned;
  let reads = 0;
  const writes: string[] = [];
  const unhandled = new Set<string>();
  const actor = contractLocaleActor();
  if (!actor.activeCompany) throw new Error('Missing fictional Company');
  const grants = withCompanyGrants(
    actor.activeCompany.grants,
    {
      bundle: 'company_contract_approver',
      version: 'v1',
      assignmentId: 'approver-1535',
    },
    {
      bundle: 'company_project_access',
      version: 'v1',
      assignmentId: 'project-1535',
    },
    {
      bundle: 'company_project_approver',
      version: 'v1',
      assignmentId: 'project-approver-1535',
    },
    ...(startsSigned
      ? [
          userRequest,
          {
            bundle: 'company_task_manager',
            version: 'v1',
            assignmentId: '40000000-0000-4000-8000-000000000935',
          } as const,
        ]
      : []),
  );
  const now = '2026-10-17T12:00:00.000Z';
  const run = {
    ...contractQualityRun({ evaluatedAt: now }),
    actorWorkspaceMembershipId: ids.member,
    results: contractQualityRun().results.map((result) => ({
      ...result,
      status: 'PASS',
    })),
  };
  const decision = {
    id: 'decision-1535',
    contractVersionId: ids.version,
    revision: 2,
    kind: 'APPROVE',
    actorWorkspaceMembershipId: ids.member,
    decidedAt: now,
    qualityRun: run,
    acknowledgedWarningCodes: [],
    representationChecksum: contractLocaleChecksum,
  };
  const signature = {
    id: 'signature-1535',
    contractVersionId: ids.version,
    revision: 3,
    evidenceKind: 'SIMULATED',
    provenance: 'ILLUSTRATIVE',
    provisional: true,
    actorWorkspaceMembershipId: ids.member,
    recordedAt: now,
    providerSignatoryLabel: 'Fictional provider',
    clientSignatoryLabel: 'Fictional client',
    providerSignedOn: '2026-10-17',
    clientSignedOn: '2026-10-17',
    note: null,
    qualityRun: run,
    acknowledgedWarningCodes: [],
    representationChecksum: contractLocaleChecksum,
  };
  const project = {
    id: 'project-1535',
    title: 'Fictional delivery project',
    status: 'preparatory' as const,
    createdAt: now,
  };
  const candidate = {
    ...project,
    id: 'existing-project-1535',
    title: 'Fictional existing project',
  };
  function linkedProjectFor(target: typeof project) {
    return {
      project: target,
      link: {
        id: 'link-1535',
        contractId: ids.contract,
        projectId: target.id,
        revision: 4,
        created: true,
        actorWorkspaceMembershipId: ids.member,
        linkedAt: now,
      },
    };
  }
  let linked: ReturnType<typeof linkedProjectFor> | undefined;
  const scope = { workspaceId: ids.workspace, companyId: ids.company };
  const planVersion = {
    ...source,
    ...scope,
    actor: {
      membershipId: ids.member,
      displayName: actor.displayName,
    },
  };
  const plans = {
    items: cataloguePage.items.map((plan) => ({
      ...plan,
      ...scope,
      head: planVersion,
    })),
  };
  function contract() {
    const record = contractLocaleRecord();
    return {
      ...record,
      revision: linked ? 4 : signed ? 3 : approved ? 2 : 1,
      linkedProjects: linked ? [{ ...linked.project, link: linked.link }] : [],
      version: {
        ...record.version,
        latestQualityRun: checked ? run : null,
        decisionState: approved ? 'APPROVED' : 'PENDING',
        decision: approved ? decision : null,
        executionState: signed ? 'EXECUTED' : 'NOT_EXECUTED',
        signature: signed ? signature : null,
      },
    };
  }
  function deal() {
    const currentStage = linked ? 'delivery' : created ? 'contract' : 'offer';
    return dealDetailFor(contractLocaleRequest, {
      nextAction: linked
        ? 'Begin delivery'
        : created
          ? 'Review the Contract'
          : 'Create the Contract',
      thread: { kind: 'in_progress', currentStage },
      stages: [
        {
          stage: 'request',
          marker: 'done',
          capturedAt: contractLocaleRequest.capturedAt,
          clientAssociationStatus: 'visible',
        },
        { stage: 'costing', marker: 'not_available' },
        {
          stage: 'offer',
          marker: created ? 'done' : 'current',
          offer: {
            versionId: contractLocaleAcceptedOffer.version.id,
            versionNumber: 1,
            decisionState: 'APPROVED',
            transmissionState: 'TRANSMITTED',
            clientResponseState: 'ACCEPTED',
            validUntil: '2026-11-01T23:59:59.999Z',
          },
        },
        {
          stage: 'contract',
          marker: linked ? 'done' : created ? 'current' : 'upcoming',
          agreements: created
            ? [
                {
                  id: ids.contract,
                  kind: 'CONTRACT',
                  versionNumber: 1,
                  decisionState: approved ? 'APPROVED' : 'PENDING',
                  executionState: signed ? 'EXECUTED' : 'NOT_EXECUTED',
                },
              ]
            : [],
        },
        {
          stage: 'delivery',
          marker: linked ? 'current' : 'upcoming',
          projects: linked ? [linked.project] : [],
        },
        { stage: 'closure', marker: 'not_available' },
        { stage: 'collection', marker: 'not_applicable', link: 'not_linked' },
      ],
    });
  }
  function reply({
    method,
    url,
  }: {
    method: string;
    url: URL;
    body?: unknown;
  }): { status: number; json: unknown } {
    const path = url.pathname;
    const ok = (json: unknown, status = 200) => ({ status, json });
    if (method !== 'GET') writes.push(`${method} ${path}`);
    if (path === '/api/access/current-actor')
      return ok({
        ...actor,
        activeCompany: { ...actor.activeCompany, grants },
      });
    if (path === '/api/deals')
      return ok({ items: [dealSummaryFor(contractLocaleRequest, deal())] });
    if (path === `/api/deals/${ids.opportunity}`) {
      reads++;
      return ok(deal());
    }
    if (path === base && method === 'POST') {
      created = true;
      return ok(contract(), 201);
    }
    if (path === base)
      return ok({ contract: created ? contract() : null, precontract: null });
    const version = `${base}/versions/${ids.version}`;
    if (path === version) return ok({ contract: contract() });
    if (path === `${version}/quality-checks` && method === 'POST') {
      checked = true;
      return ok(run, 201);
    }
    if (path === `${version}/quality-checks`)
      return ok({ items: checked ? [run] : [], nextCursor: null });
    if (path === `${version}/quality-checks/${run.id}` && checked)
      return ok(run);
    if (path === `${version}/approve` && method === 'POST') {
      approved = true;
      return ok(decision, 201);
    }
    if (path === `${version}/signature` && method === 'POST') {
      signed = true;
      return ok(signature, 201);
    }
    if (path === `${base}/project-candidates`)
      return ok({
        items: startsSigned
          ? [
              {
                ...candidate,
                alreadyLinked: linked?.project.id === candidate.id,
                otherContracts: [],
              },
            ]
          : [],
      });
    if (path === `${base}/projects` && method === 'POST') {
      linked = linkedProjectFor(candidate);
      return ok(linked.link, 201);
    }
    if (path === '/api/mission-plans') return ok(plans);
    if (path === `/api/mission-plans/${source.planId}/versions/${source.id}`)
      return ok({ version: planVersion });
    if (
      (path === `${base}/projects/create` ||
        path === `${base}/projects/create-from-mission-plan`) &&
      method === 'POST'
    ) {
      linked = linkedProjectFor(project);
      return ok(linked, 201);
    }
    try {
      return ok(
        readContractLocaleFixture({
          path,
          hasCompany: true,
          recorded: created,
        }),
      );
    } catch {
      unhandled.add(`${method} ${path}`);
      return ok({}, 404);
    }
  }
  return {
    reply,
    writes,
    unhandled,
    project,
    candidate,
    run,
    dealReads: () => reads,
  };
}
