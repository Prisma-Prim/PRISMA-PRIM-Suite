import { webcrypto } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { pdfReply } from './commercial-pdf/commercial-pdf.test-fixture';
import type { CommercialPdfTarget } from './commercial-pdf/commercial-pdf-response';
import {
  modelContractApprovalFixture,
  modelContractFixture,
  modelContractQualityFixture,
  modelContractSourceOfferFixture,
  selectedContractModelFixture,
} from './contract/model-contract.fixture';
import {
  reportedSigningFixture,
  signingActor,
  signingIntent,
  signingPdf,
} from './contract/reported-signing.fixture';
import { renderInInterface } from './test/app-interface';
import {
  buildClientRequest,
  requestListItemFor,
} from './test/commercial-intake-responses';
import { openContractInInterface } from './test/contract-interface';
import { dealDetailFor, dealSummaryFor } from './test/deal-responses';
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';
import { selectOption } from './test/select-option';

const source = modelContractFixture();
const request = buildClientRequest({
  id: source.clientRequestId,
  companyId: source.companyId,
  subject: 'Synthetic model Contract Request',
  originalText: 'Synthetic consulting requirements',
  capturedByWorkspaceMembershipId: signingActor.workspaceMembershipId,
  clientAssociationStatus: 'visible',
  clientReference: {
    originalClientId: source.originalClientAccountId,
    currentClientId: source.originalClientAccountId,
    displayName: 'Synthetic consulting Client',
  },
  initialOpportunity: {
    id: source.opportunityId,
    title: 'Prepare the model Contract',
    responsibleActor: {
      workspaceMembershipId: signingActor.workspaceMembershipId,
      displayName: signingActor.displayName,
    },
  },
});
const base = `/api/contracts/opportunities/${source.opportunityId}`;
const versionPath = `${base}/versions/${source.version.id}`;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#requests');
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:model-contract-1535');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/** Stateful synthetic HTTP boundary; production owners perform every UI command. */
async function serve({ prepared = false }: { prepared?: boolean } = {}) {
  const document = await PDFDocument.create();
  document.addPage().drawText('Synthetic received Contract PDF.');
  const receivedBytes = new Uint8Array(
    await document.save({ useObjectStreams: false }),
  );
  const sha256 = Array.from(
    new Uint8Array(await webcrypto.subtle.digest('SHA-256', receivedBytes)),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
  const exactPdf = { ...signingPdf, size: receivedBytes.length, sha256 };
  const declaration = {
    ...reportedSigningFixture(),
    pdf: { access: 'granted', reference: exactPdf },
  };
  const approval = modelContractApprovalFixture();
  const rejection = {
    id: approval.id,
    contractVersionId: source.version.id,
    revision: 2,
    actorWorkspaceMembershipId: signingActor.workspaceMembershipId,
    decidedAt: approval.decidedAt,
    kind: 'REJECT',
    reason: 'The exact annex needs a corrected activity scope.',
  };
  let created = prepared;
  let checked = false;
  let decided: 'approve' | 'reject' | null = null;
  let signed = false;
  let dealReads = 0;
  const writes: {
    path: string;
    body: unknown;
    company: string | null;
    key: string | null;
  }[] = [];
  const unhandled = new Set<string>();
  const pdfTarget = {
    kind: 'contract',
    workspaceId: signingActor.workspaceId,
    companyId: source.companyId,
    opportunityId: source.opportunityId,
    rootId: source.id,
    reference: source.illustrativeReference,
    versionId: source.version.id,
    versionNumber: 1,
    provenance: 'COMPANY_MODEL_OFFER',
    language: 'ro',
    createdAt: source.version.createdAt,
    sourceRendererCode: 'COMPANY_CONSULTING_CONTRACT_RO',
    sourceRendererVersion: 1,
    sourceHtmlSha256: source.version.representation.sha256,
  } satisfies CommercialPdfTarget;
  function contract() {
    return {
      ...source,
      revision: signed ? 3 : decided ? 2 : 1,
      version: {
        ...source.version,
        latestQualityRun: checked ? modelContractQualityFixture() : null,
        decisionState:
          decided === 'approve'
            ? 'APPROVED'
            : decided === 'reject'
              ? 'REJECTED'
              : 'PENDING',
        decision:
          decided === 'approve'
            ? approval
            : decided === 'reject'
              ? rejection
              : null,
        executionState: signed ? 'EXECUTED' : 'NOT_EXECUTED',
        signature: signed ? declaration : null,
      },
    };
  }
  function deal() {
    const original = dealDetailFor(request);
    return {
      ...original,
      nextAction: signed
        ? 'Start preparing delivery'
        : decided
          ? 'Record the signing declaration'
          : created
            ? 'Review the exact model Contract'
            : 'Prepare the model Contract',
      thread: {
        kind: 'in_progress',
        currentStage: created ? 'contract' : 'offer',
      },
      stages: original.stages.map((stage) => {
        if (stage.stage === 'request') return { ...stage, marker: 'done' };
        if (stage.stage === 'offer')
          return {
            stage: 'offer',
            marker: created ? 'done' : 'current',
            offer: {
              versionId: source.version.sourceOfferVersionId,
              versionNumber: 1,
              decisionState: 'APPROVED',
              transmissionState: 'TRANSMITTED',
              clientResponseState: 'PENDING',
              validUntil: '2026-12-31T23:59:59.999Z',
            },
          };
        if (stage.stage === 'contract')
          return {
            stage: 'contract',
            marker: created ? 'current' : 'upcoming',
            agreements: created
              ? [
                  {
                    id: source.id,
                    kind: 'CONTRACT',
                    versionNumber: 1,
                    decisionState:
                      decided === 'approve'
                        ? 'APPROVED'
                        : decided === 'reject'
                          ? 'REJECTED'
                          : 'PENDING',
                    executionState: signed ? 'EXECUTED' : 'NOT_EXECUTED',
                  },
                ]
              : [],
          };
        return stage;
      }),
    };
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://application.test');
    const path = url.pathname;
    const method = init?.method ?? 'GET';
    if (method === 'POST') {
      writes.push({
        path,
        body:
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        company: new Headers(init?.headers).get('x-company-context-id'),
        key: new Headers(init?.headers).get('idempotency-key'),
      });
      if (path === `${base}/from-approved-model`) {
        created = true;
        return Response.json(contract(), { status: 201 });
      }
      if (path === `${versionPath}/quality-checks`) {
        checked = true;
        return Response.json(modelContractQualityFixture(), { status: 201 });
      }
      if (path === `${versionPath}/approve`) {
        decided = 'approve';
        return Response.json(approval, { status: 201 });
      }
      if (path === `${versionPath}/reject`) {
        decided = 'reject';
        return Response.json(rejection, { status: 201 });
      }
      if (path === `${versionPath}/signing-declarations`) {
        signed = true;
        return Response.json(declaration, { status: 201 });
      }
      throw new Error(`Unexpected model Contract mutation: ${method} ${path}`);
    }
    if (path === '/api/access/current-actor')
      return Response.json(signingActor);
    if (path === '/api/companies')
      return Response.json([
        { id: source.companyId, displayName: 'Synthetic Contract Company' },
      ]);
    if (path === '/api/activity-log') return Response.json({ events: [] });
    if (path === '/api/clients')
      return Response.json([
        {
          id: source.originalClientAccountId,
          displayName: 'Synthetic consulting Client',
          relatedToActiveCompany: true,
        },
      ]);
    if (path.endsWith('/legal-entities'))
      return Response.json({ clientVersion: 1, legalEntities: [] });
    if (path === '/api/commercial-intake/requests')
      return Response.json({ items: [requestListItemFor(request)] });
    if (path === `/api/commercial-intake/requests/${request.id}`)
      return Response.json(request);
    if (path === '/api/deals')
      return Response.json({ items: [dealSummaryFor(request)] });
    if (path === `/api/deals/${source.opportunityId}`) {
      dealReads++;
      return Response.json(deal());
    }
    if (path === `/api/offers/opportunities/${source.opportunityId}`)
      return Response.json({ offer: modelContractSourceOfferFixture() });
    if (path === base || path === versionPath)
      return Response.json({
        contract: created ? contract() : null,
        precontract: null,
      });
    if (path === `${base}/model-selection`)
      return Response.json({ selection: selectedContractModelFixture });
    if (path === `${base}/versions`)
      return Response.json({
        items: created
          ? [
              {
                id: source.version.id,
                versionNumber: 1,
                createdAt: source.version.createdAt,
                supersededByVersionId: null,
              },
            ]
          : [],
        nextCursor: null,
      });
    if (path === `${versionPath}/signing-declarations/pdf-candidates`)
      return Response.json({
        items: [exactPdf],
        nextCursor: null,
        warningCodes: signingIntent.acknowledgedWarningCodes,
      });
    if (path === `${versionPath}/pdf`) return pdfReply(pdfTarget);
    if (
      path ===
      `/api/documents/${exactPdf.documentId}/versions/${exactPdf.documentVersionId}/content/${exactPdf.representationId}`
    )
      return new Response(receivedBytes, {
        headers: {
          'content-type': 'application/pdf',
          'content-length': String(receivedBytes.length),
        },
      });
    unhandled.add(`${method} ${path}`);
    return Response.json({}, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return { writes, unhandled, exactPdf, fetch, dealReads: () => dealReads };
}

async function open() {
  renderInInterface(
    'clarity',
    <App identity={deterministicBrowserIdentity()} />,
  );
  await openContractInInterface('clarity', request);
}

async function fillDeclaration() {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Load eligible received PDFs' }),
  );
  selectOption(
    await screen.findByLabelText(
      'Select the exact preserved received Contract PDF',
    ),
    signingPdf.representationId,
  );
  for (const [legend, value] of [
    ['Reported provider signatory', signingIntent.providerSignatory],
    ['Reported Client signatory', signingIntent.clientSignatory],
  ] as const) {
    const group = screen.getByRole('group', { name: legend });
    fireEvent.change(within(group).getByLabelText('Literal signatory label'), {
      target: { value: value.label },
    });
    if (value.signedOn !== null)
      fireEvent.change(
        within(group).getByLabelText('Reported signing date (blank = unknown)'),
        { target: { value: value.signedOn } },
      );
    if (value.mandate.kind === 'DECLARED_UNVERIFIED') {
      selectOption(
        within(group).getByLabelText('Reported mandate'),
        'DECLARED_UNVERIFIED',
      );
      if (!('basis' in value.mandate))
        throw new Error('Expected the declared fixture mandate.');
      fireEvent.change(within(group).getByLabelText('Literal mandate basis'), {
        target: { value: value.mandate.basis },
      });
    }
  }
  fireEvent.change(
    screen.getByLabelText(
      'Basis for comparing this exact PDF, approved Contract and Offer',
    ),
    { target: { value: signingIntent.concordanceBasis } },
  );
  fireEvent.change(
    screen.getByLabelText(
      'Basis for this case accepting the exact Offer through both reported signatures',
    ),
    { target: { value: signingIntent.acceptanceBasis } },
  );
  for (const checkbox of within(
    screen.getByRole('group', {
      name: 'Acknowledge the complete current warning set again',
    }),
  ).getAllByRole('checkbox'))
    fireEvent.click(checkbox);
}

describe('Model Contract on the Clarity deal', () => {
  it('EX-112 EX-113 EX-114 prepares the Romanian Contract and annex, checks and approves beside its exact document, then declares signing with the exact received PDF', async () => {
    const api = await serve();
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    await open();
    const form = await screen.findByRole('form', {
      name: 'Prepare full non-official Contract',
    });
    await waitFor(() =>
      expect(
        within(form).getByRole('button', {
          name: 'Prepare full non-official Contract',
        }),
      ).toBeEnabled(),
    );
    selectOption(
      within(form).getByLabelText('Select the exact source Offer Version'),
      source.version.sourceOfferVersionId,
    );
    selectOption(
      within(form).getByLabelText('Select the approved Contract model Version'),
      selectedContractModelFixture.versionId,
    );
    for (const [label, value] of [
      [
        'Declared document date',
        source.version.modelGeneration.caseDetails.documentDate,
      ],
      [
        'Case Client requisites and representative wording',
        source.version.modelGeneration.caseDetails.clientDetails,
      ],
      [
        'Source concordance basis',
        source.version.modelGeneration.caseDetails.sourceConcordanceBasis,
      ],
    ] as const)
      fireEvent.change(within(form).getByLabelText(label), {
        target: { value },
      });
    fireEvent.click(within(form).getByRole('checkbox'));
    const initialReads = api.dealReads();
    fireEvent.click(
      within(form).getByRole('button', {
        name: 'Prepare full non-official Contract',
      }),
    );
    const frame = await screen.findByTitle('Corresponding Contract and annex');
    expect(frame).toHaveAttribute('srcdoc', source.version.representation.html);
    expect(frame).toHaveAttribute('sandbox', '');
    expect(
      screen.getByText(
        source.version.modelGeneration.modelSource.content.annex.title,
      ),
    ).toBeVisible();
    for (const activity of source.version.modelGeneration.modelSource.content
      .annex.activities)
      expect(screen.getByText(activity.title)).toBeVisible();
    await waitFor(() => expect(api.dealReads()).toBeGreaterThan(initialReads));
    expect(api.writes[0]).toMatchObject({
      path: `${base}/from-approved-model`,
      company: source.companyId,
      body: {
        sourceOfferVersionId: source.version.sourceOfferVersionId,
        modelVersionId: selectedContractModelFixture.versionId,
        modelApprovalDecisionId:
          selectedContractModelFixture.approvalDecisionId,
        ...source.version.modelGeneration.caseDetails,
      },
    });

    const review = frame.closest('.clarity-contract-review');
    if (!(review instanceof HTMLElement))
      throw new Error('Expected document beside the exact-version decision.');
    expect(
      within(review).getByLabelText('Exact Contract and annex review basis'),
    ).toBeVisible();
    fireEvent.click(
      within(review).getByRole('button', {
        name: 'Run Contract Quality Checks',
      }),
    );
    await screen.findByText('Contract checks recorded.');
    for (const checkbox of within(review).getAllByRole('checkbox', {
      name: 'I acknowledge this warning',
    }))
      fireEvent.click(checkbox);
    fireEvent.change(
      within(review).getByLabelText('Exact Contract and annex review basis'),
      { target: { value: modelContractApprovalFixture().reviewBasis } },
    );
    fireEvent.click(
      within(review).getByRole('button', {
        name: 'Approve exact Contract Version',
      }),
    );
    await screen.findByText('Internal Contract decision recorded.');
    expect(
      within(review).getByTitle('Corresponding Contract and annex'),
    ).toHaveAttribute('srcdoc', source.version.representation.html);
    expect(api.writes[2]?.body).toEqual({
      expectedContractRevision: 1,
      acknowledgedWarningCodes: signingIntent.acknowledgedWarningCodes,
      reviewBasis: modelContractApprovalFixture().reviewBasis,
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Download exact non-official Contract HTML',
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Download non-official PDF' }),
    );
    await waitFor(() => expect(downloads).toHaveLength(2));

    await fillDeclaration();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Declare both reported signatures, concordance and case acceptance',
      }),
    );
    const record = await screen.findByRole('region', {
      name: 'Recorded declaration',
    });
    expect(record).toHaveTextContent(
      signingIntent.providerSignatory.label.trim(),
    );
    expect(record).toHaveTextContent(
      signingIntent.clientSignatory.label.trim(),
    );
    expect(record).toHaveTextContent(signingIntent.acceptanceBasis.trim());
    expect(api.writes[3]).toMatchObject({
      path: `${versionPath}/signing-declarations`,
      body: signingIntent,
      company: source.companyId,
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Download this exact PDF' }),
    );
    await waitFor(() => expect(downloads).toHaveLength(3));
    expect(downloads[2]).toBe(api.exactPdf.fileName);
    expect(
      api.fetch.mock.calls.some(([input]) =>
        String(input).includes(`/content/${api.exactPdf.representationId}`),
      ),
    ).toBe(true);
    expect(api.writes.map((write) => write.path)).toEqual([
      `${base}/from-approved-model`,
      `${versionPath}/quality-checks`,
      `${versionPath}/approve`,
      `${versionPath}/signing-declarations`,
    ]);
    expect(api.writes.every((write) => write.key !== null)).toBe(true);
    expect(
      [...api.unhandled].filter((path) => path.includes('/api/contracts/')),
    ).toEqual([]);
    expect(screen.getByRole('region', { name: 'Next step' })).toHaveTextContent(
      'Start preparing delivery',
    );
  });

  it('EX-113 rejects the model Contract with its reason beside the exact document', async () => {
    const api = await serve({ prepared: true });
    await open();
    const frame = await screen.findByTitle('Corresponding Contract and annex');
    const review = frame.closest('.clarity-contract-review');
    if (!(review instanceof HTMLElement))
      throw new Error('Expected the exact Contract beside its decision.');
    fireEvent.change(
      within(review).getByLabelText('Internal rejection reason'),
      {
        target: { value: 'The exact annex needs a corrected activity scope.' },
      },
    );
    fireEvent.click(
      within(review).getByRole('button', {
        name: 'Reject exact Contract Version',
      }),
    );
    expect(
      await screen.findByText('Internal Contract decision recorded.'),
    ).toBeVisible();
    expect(
      within(review).getByTitle('Corresponding Contract and annex'),
    ).toHaveAttribute('srcdoc', source.version.representation.html);
    expect(within(review).getByText(/Rejected internally/u)).toBeVisible();
    expect(api.writes).toEqual([
      {
        path: `${versionPath}/reject`,
        body: {
          expectedContractRevision: 1,
          reason: 'The exact annex needs a corrected activity scope.',
        },
        company: source.companyId,
        key: expect.any(String),
      },
    ]);
  });
});
