import {
  bundleLabel,
  type AssignmentBundle,
} from '../access/assignment-bundles';
import type { InterfacePreference } from '../clarity/interface-preference';
import { fireEvent, screen, within } from './render-with-interface-locale';

/** The Tasks views both interfaces offer, by their visible names. */
export type TaskViewName =
  | 'My Tasks'
  | 'Unassigned Tasks'
  | 'Blocked Tasks'
  | 'Team Tasks'
  | 'Internal Tasks';

/**
 * Opens a Tasks view through each frame's own navigation: the current
 * interface lists it in the primary navigation; Clarity opens the Tasks entry
 * and then the view in its "Tasks views" navigation (#1542).
 */
export function openTaskView(
  appInterface: InterfacePreference,
  name: TaskViewName,
) {
  const navigation = screen.getByRole('navigation', {
    name: 'Primary navigation',
  });
  if (appInterface === 'current') {
    fireEvent.click(within(navigation).getByRole('link', { name }));
    return;
  }
  if (!screen.queryByRole('navigation', { name: 'Tasks views' }))
    fireEvent.click(within(navigation).getByRole('link', { name: 'Tasks' }));
  fireEvent.click(
    within(screen.getByRole('navigation', { name: 'Tasks views' })).getByRole(
      'link',
      { name },
    ),
  );
}

const taskViews: readonly TaskViewName[] = [
  'My Tasks',
  'Unassigned Tasks',
  'Blocked Tasks',
  'Team Tasks',
  'Internal Tasks',
];
function isTaskView(label: string): label is TaskViewName {
  return taskViews.some((view) => view === label);
}

/** Clarity's menu entries for the current interface's labels that differ. */
const clarityEntries: Readonly<Record<string, string>> = {
  Projects: 'Missions and audits',
  Overview: 'Today',
};

/**
 * Opens a section by the current interface's menu label in either frame: a
 * Tasks view through its entry, Projects under Missions and audits and the
 * overview as Today in Clarity, any other section by the same label.
 */
export function navigateIn(appInterface: InterfacePreference, label: string) {
  if (isTaskView(label)) {
    openTaskView(appInterface, label);
    return;
  }
  if (appInterface === 'clarity' && label === 'Team & access') {
    if (!screen.queryByRole('navigation', { name: 'Settings sections' }))
      navigateIn(appInterface, 'Settings');
    fireEvent.click(
      within(
        screen.getByRole('navigation', { name: 'Settings sections' }),
      ).getByRole('link', { name: label }),
    );
    return;
  }
  const name =
    appInterface === 'clarity' ? (clarityEntries[label] ?? label) : label;
  fireEvent.click(
    within(
      screen.getByRole('navigation', { name: 'Primary navigation' }),
    ).getByRole('link', { name }),
  );
}

/** The link that marks the selected Tasks view as the current page. */
export function taskViewLink(
  appInterface: InterfacePreference,
  name: TaskViewName,
) {
  const navigation = screen.getByRole('navigation', {
    name: appInterface === 'current' ? 'Primary navigation' : 'Tasks views',
  });
  return within(navigation).getByRole('link', { name });
}

/** Opens the same preparatory Project form in either interface. */
export async function projectTitleEditor(appInterface: InterfacePreference) {
  const projects = await screen.findByRole('region', { name: 'Projects' });
  const title = within(projects).queryByRole('textbox', {
    name: 'Project title',
  });
  if (appInterface === 'clarity' && !title)
    fireEvent.click(
      await within(projects).findByRole('button', {
        name: 'Preparatory Project',
      }),
    );
  return within(projects).findByRole('textbox', { name: 'Project title' });
}

/** Changes a member's Company grant through Clarity Settings. */
export async function changeCompanyRight({
  member,
  company,
  bundle,
  operation,
}: {
  member: string;
  company: string;
  bundle: AssignmentBundle;
  operation: 'grant' | 'revoke';
}) {
  navigateIn('clarity', 'Team & access');
  const team = await screen.findByRole('region', { name: 'Team & access' });
  const panel = within(team).queryByRole('dialog', {
    name: member,
  });
  if (!panel)
    fireEvent.click(await within(team).findByRole('button', { name: member }));
  const rightsPanel = await within(team).findByRole('dialog', { name: member });
  const rights = within(rightsPanel);
  fireEvent.click(rights.getByRole('button', { name: company }));
  fireEvent.click(
    rights.getByRole('switch', {
      name:
        bundle === 'document-content-reader'
          ? 'Company confidential PDF reader'
          : bundleLabel(bundle),
      checked: operation === 'revoke',
    }),
  );
  await rights.findByText(
    operation === 'grant'
      ? 'Access granted. Server state refreshed.'
      : 'Access revoked. Server state refreshed.',
  );
  return rightsPanel;
}

/** The signed-in Actor name is in the user menu in Clarity. */
export function actorName(appInterface: InterfacePreference, name: string) {
  if (appInterface === 'clarity') {
    const menu = screen.getByRole('button', { name: 'User menu' });
    if (menu.getAttribute('aria-expanded') !== 'true') fireEvent.click(menu);
  }
  return screen.findByText(name);
}
