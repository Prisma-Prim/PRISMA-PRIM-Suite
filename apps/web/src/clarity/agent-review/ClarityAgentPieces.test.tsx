import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { companyGrants } from '../../access/company-grants.test-fixture';
import { deferred } from '../../production-shell/production-shell-context.test-fixtures';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '../../test/render-with-interface-locale';
import { selectOption } from '../../test/select-option';
import { ClarityAgentPieces } from './ClarityAgentPieces';

// Fictional member, Case and pieces; no real Client data.
const actor: ActorContext = {
  internalUserId: '00000000-0000-4000-8000-000000002701',
  workspaceMembershipId: '00000000-0000-4000-8000-000000003701',
  workspaceId: '00000000-0000-4000-8000-000000004701',
  workspaceName: 'Fictional Workspace',
  displayName: 'Ana Fictiv',
  email: 'ana@example.test',
  active: true,
  workspacePermissions: [],
  activeCompany: {
    id: '00000000-0000-4000-8000-000000001701',
    displayName: 'Fictional Certification Body',
    grants: [],
  },
};
const CASE_ID = '00000000-0000-4000-8000-000000005701';
const COPY_PIECE = '00000000-0000-4000-8000-000000007701';
const UPLOADED_PIECE = '00000000-0000-4000-8000-000000007702';
const SCAN_PIECE = '00000000-0000-4000-8000-000000007703';
const ORIGINAL_HASH = 'b'.repeat(64);

function pieces(canDeclare: boolean) {
  return {
    caseId: CASE_ID,
    originalsEstablished: false,
    canDeclare,
    pieces: [
      {
        pieceId: COPY_PIECE,
        documentTitle: 'Fictional signed questionnaire',
        category: 'document:questionnaire',
        versionNumber: 1,
        kind: 'pdf',
        state: 'readable',
        unitsTotal: 1,
        unitsReadable: 1,
        sha256: 'a'.repeat(64),
        provenance: 'declared_technical_copy',
        origin: 'received',
        approval: 'official',
        declarations: [
          {
            declarationId: '00000000-0000-4000-8000-00000000d701',
            kind: 'declared_technical_copy',
            originalSha256: ORIGINAL_HASH,
            note: 'Scanned copy of the signed paper original.',
            actor: {
              membershipId: '00000000-0000-4000-8000-000000003702',
              displayName: 'Ion Fictiv',
            },
            recordedAt: '2026-11-07T09:00:00.000Z',
          },
        ],
      },
      {
        pieceId: UPLOADED_PIECE,
        documentTitle: 'Fictional HACCP plan',
        category: 'case:evidence',
        versionNumber: 2,
        kind: 'docx',
        state: 'partial',
        unitsTotal: 3,
        unitsReadable: 2,
        sha256: 'c'.repeat(64),
        provenance: 'as_uploaded',
        origin: 'received',
        approval: 'draft',
        declarations: [],
      },
      {
        pieceId: SCAN_PIECE,
        documentTitle: 'Fictional registration scan',
        category: 'project:source',
        versionNumber: 1,
        kind: 'pdf',
        state: 'unreadable',
        unitsTotal: 1,
        unitsReadable: 0,
        sha256: 'd'.repeat(64),
        provenance: 'as_uploaded',
        origin: 'received',
        approval: 'draft',
        declarations: [],
      },
    ],
  };
}

function stubServer(canDeclare: boolean) {
  const declarations = vi.fn((body: unknown, key: string | null) => {
    void body;
    void key;
    return Response.json(
      { pieceId: UPLOADED_PIECE, provenance: 'declared_technical_copy' },
      { status: 201 },
    );
  });
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input.toString(), window.location.origin);
    if ((init?.method ?? 'GET') === 'GET')
      return url.pathname.endsWith(`/audit-assistance/cases/${CASE_ID}/pieces`)
        ? Response.json(pieces(canDeclare))
        : new Response(null, { status: 404 });
    if (
      url.pathname.endsWith(
        `/audit-assistance/cases/${CASE_ID}/pieces/${UPLOADED_PIECE}/provenance`,
      )
    )
      return declarations(
        JSON.parse(String(init?.body)),
        new Headers(init?.headers).get('idempotency-key'),
      );
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, declarations };
}

function renderPieces() {
  return render(
    <ClarityAgentPieces
      access={{ actor, identity: deterministicBrowserIdentity() }}
      caseId={CASE_ID}
    />,
  );
}

afterEach(() => vi.unstubAllGlobals());

it('discards late audio playback when only received audit source access changes', async () => {
  vi.stubEnv('VITE_AUDIT_CASE_AUDIO_ENABLED', 'true');
  const play = vi
    .spyOn(HTMLMediaElement.prototype, 'play')
    .mockResolvedValue(undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    play.mockRestore();
  });
  const wave = Buffer.from(
    '524946462c00000057415645666d74201000000001000100401f0000401f00000100080064617461080000000102030405060708',
    'hex',
  );
  const source = {
    caseId: CASE_ID,
    documentId: COPY_PIECE,
    versionId: UPLOADED_PIECE,
    sha256: createHash('sha256').update(wave).digest('hex'),
  };
  const pending = deferred<Response>();
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input.toString(), window.location.origin).pathname;
    if (path.endsWith('/pieces')) return Response.json(pieces(false));
    if (path.endsWith('/audio/playback') && init?.method === 'POST')
      return pending.promise;
    if (path.endsWith('/audio'))
      return Response.json({
        current: { ...source, durationMs: 1, revision: 1 },
        inspections: [
          {
            ...source,
            scope: 'pcm_bytes_only',
            clipId: SCAN_PIECE,
            clipStartMs: 0,
            clipDurationMs: 1,
            startMs: 0,
            endMs: 1,
            original: { startMs: 0, endMs: 1 },
            frames: 8,
            pcmSha256: createHash('sha256')
              .update(wave.subarray(44))
              .digest('hex'),
          },
        ],
        truncated: false,
      });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  const identity = deterministicBrowserIdentity();
  const company = actor.activeCompany;
  if (!company) throw new Error('Expected the fictional Company');
  const reader = {
    ...actor,
    activeCompany: {
      ...company,
      grants: companyGrants({
        bundle: 'company_received_audit_source_access',
        version: 'v1',
        assignmentId: '00000000-0000-4000-8000-00000000d706',
      }),
    },
  };
  const panel = (current: ActorContext) => (
    <ClarityAgentPieces
      access={{ actor: current, identity }}
      caseId={CASE_ID}
    />
  );
  const view = render(panel(reader));
  fireEvent.click(await screen.findByRole('button', { name: /^Listen /u }));
  const signal = () =>
    fetch.mock.calls.find(([input]) =>
      input.toString().endsWith('/playback'),
    )?.[1]?.signal;
  await waitFor(() => expect(signal()?.aborted).toBe(false));
  view.rerender(panel(actor));
  view.rerender(panel(reader));
  await act(async () => {
    pending.resolve(
      new Response(new Uint8Array(wave), {
        headers: { 'content-type': 'audio/wav' },
      }),
    );
    await pending.promise;
  });
  expect(signal()?.aborted).toBe(true);
  expect(play).not.toHaveBeenCalled();
  expect(
    await screen.findByRole('button', { name: /^Listen /u }),
  ).toBeVisible();
});

describe('Dossier pieces provenance', () => {
  it('states each piece’s provenance, origin and approval with its attributed history', async () => {
    stubServer(true);
    renderPieces();
    const copy = within(
      await screen.findByRole('article', {
        name: 'Fictional signed questionnaire',
      }),
    );
    expect(copy.getByText('Declared technical copy')).toBeTruthy();
    expect(copy.getByText('Received')).toBeTruthy();
    expect(copy.getByText('Official version')).toBeTruthy();
    expect(
      copy.getByText(/Declared technical copy — Ion Fictiv,/u),
    ).toBeTruthy();
    expect(
      copy.getByText(/Scanned copy of the signed paper original\./u),
    ).toBeTruthy();
    const uploaded = within(
      screen.getByRole('article', { name: 'Fictional HACCP plan' }),
    );
    expect(uploaded.getByText('As uploaded')).toBeTruthy();
    expect(uploaded.getByText('Draft version, not approved')).toBeTruthy();
    expect(uploaded.getByText('No declaration: as uploaded.')).toBeTruthy();
    expect(
      screen.getByText('Not every readable piece is declared original.'),
    ).toBeTruthy();
  });

  it('states how each piece was read: an unreadable scan never proves that a fact is absent', async () => {
    stubServer(true);
    renderPieces();
    const scan = within(
      await screen.findByRole('article', {
        name: 'Fictional registration scan',
      }),
    );
    expect(scan.getByText('Unreadable: no text layer')).toBeTruthy();
    expect(
      scan.getByText(/never proves that a fact is absent from the dossier\./u),
    ).toBeTruthy();
    const partial = within(
      screen.getByRole('article', { name: 'Fictional HACCP plan' }),
    );
    expect(partial.getByText('Partly readable: 2 of 3 parts')).toBeTruthy();
    expect(
      partial.getByText(/never proves that a fact is absent/u),
    ).toBeTruthy();
    const read = within(
      screen.getByRole('article', { name: 'Fictional signed questionnaire' }),
    );
    expect(read.getByText('Readable')).toBeTruthy();
    expect(read.queryByText(/never proves that a fact is absent/u)).toBeNull();
  });

  it('names each piece’s category in words, never as a code', async () => {
    stubServer(true);
    renderPieces();
    const projectDocument = within(
      await screen.findByRole('article', {
        name: 'Fictional signed questionnaire',
      }),
    );
    expect(
      projectDocument.getByText(
        /^Project document: Questionnaire reference ·/u,
      ),
    ).toBeTruthy();
    const attachment = within(
      screen.getByRole('article', { name: 'Fictional HACCP plan' }),
    );
    expect(attachment.getByText(/^Case attachment: Evidence ·/u)).toBeTruthy();
    expect(
      screen.queryByText(/document:questionnaire|case:evidence/u),
    ).toBeNull();
    // A category PRISMA does not know stays as received rather than guessed.
    const unknown = within(
      screen.getByRole('article', { name: 'Fictional registration scan' }),
    );
    expect(unknown.getByText(/^project:source ·/u)).toBeTruthy();
  });

  it('declares a technical copy only with its reason, then records it once', async () => {
    const { declarations } = stubServer(true);
    renderPieces();
    const uploaded = within(
      await screen.findByRole('article', { name: 'Fictional HACCP plan' }),
    );
    fireEvent.click(
      uploaded.getByRole('button', { name: 'Declare provenance' }),
    );
    selectOption(uploaded.getByRole('combobox'), 'declared_technical_copy');
    fireEvent.change(
      uploaded.getByLabelText('SHA-256 of the original (if known)'),
      { target: { value: ORIGINAL_HASH.toUpperCase() } },
    );
    fireEvent.click(
      uploaded.getByRole('button', { name: 'Record declaration' }),
    );
    expect(
      uploaded.getByText('A technical copy states its reason.'),
    ).toBeTruthy();
    expect(declarations).not.toHaveBeenCalled();
    fireEvent.change(uploaded.getByLabelText('Reason'), {
      target: { value: 'Exported from the client portal, not the original.' },
    });
    fireEvent.click(
      uploaded.getByRole('button', { name: 'Record declaration' }),
    );
    await waitFor(() => expect(declarations).toHaveBeenCalledTimes(1));
    expect(declarations.mock.calls[0]?.[0]).toEqual({
      kind: 'declared_technical_copy',
      originalSha256: ORIGINAL_HASH,
      note: 'Exported from the client portal, not the original.',
    });
    expect(declarations.mock.calls[0]?.[1]).toMatch(/^[0-9a-f-]{36}$/u);
    expect(await screen.findByText('Declaration recorded.')).toBeTruthy();
  });

  it('offers no declaration without the Dossier Analysis write access', async () => {
    stubServer(false);
    renderPieces();
    await screen.findByRole('article', { name: 'Fictional HACCP plan' });
    expect(
      screen.queryByRole('button', { name: 'Declare provenance' }),
    ).toBeNull();
    expect(
      screen.getByText(
        'Declaring provenance needs Dossier Analysis write access.',
      ),
    ).toBeTruthy();
  });
});

describe('Dossier pieces provenance: refusals by code', () => {
  /** Declares the HACCP plan an original, the simplest complete declaration. */
  async function declareOriginal() {
    const uploaded = within(
      await screen.findByRole('article', { name: 'Fictional HACCP plan' }),
    );
    fireEvent.click(
      uploaded.getByRole('button', { name: 'Declare provenance' }),
    );
    selectOption(uploaded.getByRole('combobox'), 'declared_original');
    fireEvent.click(
      uploaded.getByRole('button', { name: 'Record declaration' }),
    );
  }

  it('states a declaration refused for its request key in plain words', async () => {
    const { declarations } = stubServer(true);
    declarations.mockImplementation(() =>
      Response.json(
        { code: 'invalid_idempotency_key', message: 'Invalid key.' },
        { status: 400 },
      ),
    );
    renderPieces();
    await declareOriginal();
    expect(
      await screen.findByText(
        'PRISMA could not identify this request, so nothing was recorded. Reload the page and try again.',
      ),
    ).toBeTruthy();
  });

  it('asks to retype a pasted reason when the server cannot store the declaration as sent', async () => {
    const { declarations } = stubServer(true);
    declarations.mockImplementation(() =>
      Response.json(
        { code: 'invalid_provenance', message: 'Invalid provenance.' },
        { status: 400 },
      ),
    );
    renderPieces();
    await declareOriginal();
    expect(
      await screen.findByText(
        'The declaration was refused as sent. Check the provenance, the reason and the SHA-256, and retype any reason pasted from another document: it may hold a character PRISMA cannot store.',
      ),
    ).toBeTruthy();
  });
});
