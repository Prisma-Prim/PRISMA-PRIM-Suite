import { appInterfaces } from './test/app-interface';
import { expectEntryInterface } from './test/entry-interface';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from './access-composition';
import { ApplicationRoot } from './ApplicationRoot';
import { interfaceLocaleStorageKey } from './localization/interface-locale';

describe.each(appInterfaces)('Application entry (%s)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('clears the prior Workspace selection when the server rejects the session', async () => {
    localStorage.setItem(interfaceLocaleStorageKey, 'en');
    sessionStorage.setItem(
      'prisma-workspace-context',
      'aaaaaaaa-0000-4000-8000-000000000163',
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );
    expect(
      await screen.findByRole('heading', {
        name: 'PRISMA-PRIM Suite',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Make every decision traceable.')).toBeVisible();
    expectEntryInterface();
    expect(sessionStorage.getItem('prisma-workspace-context')).toBeNull();
  });
});
