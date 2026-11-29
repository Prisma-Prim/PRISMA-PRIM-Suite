import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '../test/render-with-interface-locale';
import { ClarityFrame } from './ClarityFrame';
import { InterfacePreferenceProvider } from './InterfacePreferenceProvider';

// As a migrating slice does: only the Clients tab's renderer changes in the
// table; the frame and every other tab stay as they are. My Tasks stands for
// a tab no slice has migrated yet (#1542 migrated the real one).
vi.mock('./clarity-entries', async (importOriginal) => {
  const table = await importOriginal<typeof import('./clarity-entries')>();
  return {
    ...table,
    clarityEntries: table.clarityEntries.map((entry) =>
      entry.id === 'clients'
        ? {
            ...entry,
            tabs: [
              { destination: 'clients', render: table.renderClarityScreen },
            ],
          }
        : entry.id === 'tasks'
          ? {
              ...entry,
              tabs: [
                { destination: 'my-tasks', render: table.renderCurrentScreen },
              ],
            }
          : entry,
    ),
  };
});

beforeEach(() => {
  window.history.replaceState(null, '', '/#clients');
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it('shows the Clarity screen App composed once its tab renderer is replaced', () => {
  render(
    <InterfacePreferenceProvider>
      <ClarityFrame
        context={{
          actorName: 'Ada Ionescu',
          workspaceName: 'PRISMA Workspace',
          companyName: 'PRISMA-PRIM',
        }}
        sections={[
          {
            id: 'clients',
            label: 'Clients',
            description: 'Client dossiers',
            content: <p>Current Clients component</p>,
            clarityContent: <p>Clarity Clients screen</p>,
          },
          {
            id: 'my-tasks',
            label: 'My Tasks',
            description: 'Tasks assigned to me',
            content: <p>Current My Tasks component</p>,
            clarityContent: <p>Unused Clarity My Tasks screen</p>,
          },
        ]}
        companyContext={null}
        user={{
          name: 'Ada Ionescu',
          email: 'ada@example.test',
          onSignOut() {},
        }}
        overview={null}
        recentChanges={undefined}
      />
    </InterfacePreferenceProvider>,
  );

  expect(screen.getByText('Clarity Clients screen')).toBeVisible();
  expect(screen.queryByText('Current Clients component')).toBeNull();
  expect(screen.getByText('Current My Tasks component')).not.toBeVisible();
  expect(screen.queryByText('Unused Clarity My Tasks screen')).toBeNull();
});
