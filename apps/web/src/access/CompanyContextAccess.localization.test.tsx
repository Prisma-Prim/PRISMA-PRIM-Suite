import { expectRight } from './team-rights.test-fixture';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ActorContext } from '../access-types';
import type { BrowserIdentity } from '../access-composition';
import {
  InterfaceLocaleProvider,
  interfaceLocaleStorageKey,
} from '../localization/interface-locale';
import { ClarityLocaleSelect } from '../clarity/entry/ClarityLocaleSelect';
import { selectOption } from '../test/select-option';
import { ClarityTeamAccess } from '../clarity/settings/ClarityTeamAccess';

const memberId = '11111111-1111-4111-8111-111111111111';
const otherMemberId = '11111111-1111-4111-8111-111111111112';
const companyId = '22222222-2222-4222-8222-222222222221';
const otherCompanyId = '22222222-2222-4222-8222-222222222222';
const memberName =
  'Ana {originală} / Борис {имя} — Équipe de conseil au nom volontairement très long';
const email = 'ana+literal@example.test';
const memberLabel = `${memberName} — ${email}`;
const companyName =
  'PRISMA {origine} / Компания — Entité opérationnelle au nom volontairement très long';

const actor: ActorContext = {
  internalUserId: '00000000-0000-4000-8000-000000000001',
  workspaceMembershipId: '00000000-0000-4000-8000-000000000002',
  workspaceId: '00000000-0000-4000-8000-000000000003',
  workspaceName: 'Workspace {original} / Пространство',
  displayName: 'Authorized administrator',
  email: 'administrator@example.test',
  active: true,
  workspacePermissions: ['company.assignment.manage'],
};

afterEach(() => vi.unstubAllGlobals());

it('translates canonical Director Client v2 from English to Romanian without replacing selected controls, focus or authority work', async () => {
  const getToken = vi.fn(async () => null);
  const rejectSession = vi.fn(async () => undefined);
  const signOut = vi.fn(async () => undefined);
  const identity: BrowserIdentity = {
    loaded: true,
    signedIn: true,
    getToken,
    rejectSession,
    signOut,
    signedOutView: null,
  };
  const callbacks = {
    onActorRevalidated: vi.fn(async () => undefined),
    onCompanyContextRejected: vi.fn(async () => undefined),
    onActivityRecorded: vi.fn(async () => undefined),
    onClientAuthorityChanged: vi.fn(async () => undefined),
    onWorkspaceAccessRejected: vi.fn(async () => undefined),
  };
  const requests: Array<{
    path: string;
    method: string;
    body: BodyInit | null | undefined;
  }> = [];
  const fetch = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      const path = String(input);
      requests.push({
        path,
        method: options?.method ?? 'GET',
        body: options?.body,
      });
      if (path !== '/api/company-context-assignments/administration')
        throw new Error(`Unexpected HTTP request: ${path}`);
      return Response.json({
        members: [
          { workspaceMembershipId: memberId, displayName: memberName, email },
          {
            workspaceMembershipId: otherMemberId,
            displayName: memberName,
            email,
          },
        ],
        companies: [
          { id: companyId, displayName: companyName },
          { id: otherCompanyId, displayName: companyName },
        ],
        assignments: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            workspaceMembershipId: memberId,
            companyId,
            bundle: 'Company Director Client Access',
            permissionSetVersion: 'v2',
            active: true,
          },
        ],
      });
    },
  );
  vi.stubGlobal('fetch', fetch);
  localStorage.setItem(interfaceLocaleStorageKey, 'en');
  render(
    <InterfaceLocaleProvider>
      <ClarityLocaleSelect />
      <ClarityTeamAccess actor={actor} identity={identity} {...callbacks} />
    </InterfaceLocaleProvider>,
  );

  const member = await screen.findByText(
    `${memberLabel} — Reference 10DGNSXLJLXOXC3RMYV4E8SNL`,
  );
  const [opener] = screen.getAllByRole('button', { name: memberName });
  fireEvent.click(opener);
  const company = screen.getByRole('button', {
    name: `${companyName} — Reference 20QXBLV736I61189QVFXEPZJ5`,
  });
  const right = screen.getByRole('switch', {
    name: 'Company Director Client Access',
  });
  expect(screen.getByRole('heading', { name: 'Members · 2' })).toBeVisible();
  expect(screen.getByRole('group', { name: 'Company' })).toContainElement(
    company,
  );
  expect(company).toHaveAttribute('aria-pressed', 'true');
  expectRight(right, 'v2');
  expect(right).toHaveAttribute('aria-disabled', 'false');
  expect(
    screen.getByText(
      'The version is captured when access is granted. A later version applies only after this access is revoked and granted again.',
    ),
  ).toBeVisible();
  expect(requests).toEqual([
    {
      path: '/api/company-context-assignments/administration',
      method: 'GET',
      body: undefined,
    },
  ]);
  expect(getToken).toHaveBeenCalledOnce();
  for (const callback of Object.values(callbacks))
    expect(callback).not.toHaveBeenCalled();

  const locale = screen.getByRole('combobox', { name: 'Interface language' });
  locale.focus();
  expect(locale).toHaveFocus();
  selectOption(locale, 'ro');
  await act(async () => undefined);

  expect(document.documentElement.lang).toBe('ro');
  expect(localStorage.getItem(interfaceLocaleStorageKey)).toBe('ro');
  expect(screen.getByRole('combobox', { name: 'Limba interfeței' })).toBe(
    locale,
  );
  expect(locale).toHaveFocus();
  expect(screen.getAllByRole('button', { name: memberName })[0]).toBe(opener);
  expect(
    screen.getByText(`${memberLabel} — Referință 10DGNSXLJLXOXC3RMYV4E8SNL`),
  ).toBe(member);
  expect(
    screen.getByRole('button', {
      name: `${companyName} — Referință 20QXBLV736I61189QVFXEPZJ5`,
    }),
  ).toBe(company);
  expect(company).toHaveAttribute('aria-pressed', 'true');
  expect(company).toBeEnabled();
  expect(
    screen.getByRole('switch', {
      name: 'Accesul directorului companiei la clienți',
    }),
  ).toBe(right);
  expect(right).toHaveAttribute('aria-checked', 'true');
  expect(right).toHaveAttribute('aria-disabled', 'false');
  expect(right).toHaveAccessibleDescription('Acordat — versiunea capturată v2');
  expect(fetch).toHaveBeenCalledOnce();
  expect(getToken).toHaveBeenCalledOnce();
  expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  expect(rejectSession).not.toHaveBeenCalled();
  expect(signOut).not.toHaveBeenCalled();
  for (const callback of Object.values(callbacks))
    expect(callback).not.toHaveBeenCalled();

  expect(screen.getByRole('heading', { name: 'Membri · 2' })).toBeVisible();
  expect(screen.getByRole('group', { name: 'Companie' })).toContainElement(
    company,
  );
  expect(
    screen.getByText(
      'Versiunea este capturată la acordarea accesului. O versiune ulterioară se aplică numai după revocarea și acordarea din nou a acestui acces.',
    ),
  ).toBeVisible();
});
