import { act, fireEvent, screen, within } from './render-with-interface-locale';
import type { AppInterface } from './app-interface';

/**
 * The steps of the Request App tests that differ between the interfaces
 * (#1533). The current interface lists sections in its left menu; Clarity
 * lists entries, each section a view of its entry, and opens a Request's
 * detail inside its deal page. Everything after these steps is the same.
 */
const clarityEntryOf: Readonly<Record<string, string>> = {
  'Client Requests': 'Deals',
  Clients: 'Clients',
  'Team & access': 'Settings',
};

/** Opens a section by its current-interface label in either interface. */
export function navigateInInterface(appInterface: AppInterface, label: string) {
  const primary = screen.getByRole('navigation', {
    name: 'Primary navigation',
  });

  const entry = clarityEntryOf[label];
  if (!entry) throw new Error(`No Clarity entry is known for ${label}.`);
  fireEvent.click(within(primary).getByRole('link', { name: entry }));
  // An entry lists its sections as views, or as Settings lists its own.
  const views =
    screen.queryByRole('navigation', { name: `${entry} views` }) ??
    screen.queryByRole('navigation', { name: `${entry} sections` });
  if (views) fireEvent.click(within(views).getByRole('link', { name: label }));
}

/** One Company access bundle granted or revoked from Team & access. */
export type AccessChange = Readonly<{
  operation: 'grant' | 'revoke';
  member: Readonly<{ workspaceMembershipId: string; displayName: string }>;
  company: Readonly<{ id: string; displayName: string }>;
  /** The bundle's value in the current interface's form, e.g. `director-client`. */
  bundle: string;
  /** Its label in Clarity's rights panel, e.g. `Company Director Client Access`. */
  bundleLabel: string;
}>;

/**
 * Grants or revokes a Company access bundle and waits for App's refreshed
 * server state: through the current interface's Company access form, or
 * through the member's rights panel of Clarity's Settings console, which it
 * closes again.
 */
export async function publishAccessInInterface(
  appInterface: AppInterface,
  change: AccessChange,
) {
  const done =
    change.operation === 'grant'
      ? 'Access granted. Server state refreshed.'
      : 'Access revoked. Server state refreshed.';
  navigateInInterface(appInterface, 'Team & access');

  const team = await screen.findByRole('region', { name: 'Team & access' });
  fireEvent.click(
    await within(team).findByRole('button', {
      name: change.member.displayName,
    }),
  );
  const panel = screen.getByRole('dialog', { name: change.member.displayName });
  fireEvent.click(
    within(panel).getByRole('button', { name: change.company.displayName }),
  );
  fireEvent.click(
    within(panel).getByRole('switch', { name: change.bundleLabel }),
  );
  await within(panel).findByText(done);
  fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
}

/**
 * Opens a Request detail from the loaded list: its row in the current
 * interface, its deal's row and then its Request stage in Clarity.
 */
export async function openRequestInInterface(
  appInterface: AppInterface,
  request: { subject: string; title: string },
) {
  const row = await screen.findByRole('button', { name: request.title });
  // Settle the detail effects before a test types into the detail.
  await act(async () => {
    fireEvent.click(row);
  });
  return screen.findByRole('article', { name: request.subject });
}

/**
 * Where an exact Offer Version opens: on its deal page's Offer stage (#1534).
 */
export function offerVersionPlace() {
  return screen.findByRole('region', { name: 'Offer' });
}

/** Leaves the Request detail for the list. */
export function leaveRequestInInterface() {
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Back to deals',
    }),
  );
}

/**
 * The signed-in member's name: shown in the current shell, inside the user
 * menu in Clarity, which this opens and closes again.
 */
export function actorNameShown(
  appInterface: AppInterface,
  name: string,
): boolean {
  const menu = screen.getByRole('button', { name: 'User menu' });
  fireEvent.click(menu);
  const shown =
    within(screen.getByRole('group', { name: 'User menu' })).queryByText(
      name,
    ) !== null;
  fireEvent.click(menu);
  return shown;
}
