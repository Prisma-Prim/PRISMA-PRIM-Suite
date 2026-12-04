import type { AppInterface } from './app-interface';
import {
  bundleLabel,
  type AssignmentBundle,
} from '../access/assignment-bundles';
import { fireEvent, screen, within } from '@testing-library/react';

/**
 * The opened Project's sections that the Clarity mission space shows in a side
 * panel, with the header button that opens it. The current interface shows
 * them inline in the Project detail. The switch-over (#1548) keeps only the
 * Clarity steps.
 */
const clarityPanels = {
  Lifecycle: { opener: 'Lifecycle', panel: 'Project lifecycle' },
  'Responsible member': { opener: 'Owner', panel: 'Project owner' },
  'Project next action': {
    opener: /^(Change|History)$/u,
    panel: 'Project next action',
  },
} as const;
export type PanelledProjectSection = keyof typeof clarityPanels;

/** The menu entry that leads to the Projects section. */
export function projectsMenuLabel() {
  return 'Missions and audits';
}

/**
 * One section of the opened Project `detail`: inline in the current
 * interface, inside its panel in Clarity, which this opens when closed.
 */
export function projectDetailSection(
  appInterface: AppInterface,
  detail: HTMLElement,
  name: PanelledProjectSection,
): HTMLElement {
  const { opener, panel } = clarityPanels[name];
  if (!screen.queryByRole('dialog', { name: panel }))
    fireEvent.click(within(detail).getByRole('button', { name: opener }));
  return within(screen.getByRole('dialog', { name: panel })).getByRole(
    'region',
    { name },
  );
}

/** The listed Project's row: a list item, or a table row in Clarity. */
export function projectRowOf(button: HTMLElement): HTMLElement {
  const row = button.closest<HTMLElement>('li, tr');
  if (!row) throw new Error('The Project button is not in a listed row.');
  return row;
}

/**
 * Clarity shows an opened Project instead of the list: its "Back to Projects"
 * button returns to the list. The current interface shows both at once.
 */
export function showProjectList(
  appInterface: AppInterface,
  projects: HTMLElement,
) {
  const back = within(projects).queryByRole('button', {
    name: 'Back to Projects',
  });
  if (back) fireEvent.click(back);
}

/**
 * Clarity shows the Projects list over an opened Project after a visit to
 * another section; this returns to that Project. The current interface shows
 * both at once.
 */
export function returnToOpenProject(
  appInterface: AppInterface,
  projects: HTMLElement,
) {
  const back = within(projects).queryByRole('button', { name: /^Return to / });
  if (back) fireEvent.click(back);
}

/**
 * The Projects list, whatever is open: Clarity returns to it from the opened
 * Project through the Today screen, then closes the Project when it still
 * covers the list. The current interface shows both at once.
 */
export async function showProjectsList(
  appInterface: AppInterface,
  projects: HTMLElement,
) {
  const nav = await screen.findByRole('navigation', {
    name: 'Primary navigation',
  });
  fireEvent.click(within(nav).getByRole('link', { name: 'Today' }));
  await navigateToProjects();
  showProjectList(appInterface, projects);
}

/** Opens the listed Project whose button name matches `title`. */
export async function openProjectFromList(
  appInterface: AppInterface,
  projects: HTMLElement,
  title: string,
) {
  showProjectList(appInterface, projects);
  fireEvent.click(
    await within(projects).findByRole('button', { name: new RegExp(title) }),
  );
}

/** Shows one view of the opened Project once its views have loaded. */
export async function openProjectView(
  appInterface: AppInterface,
  detail: HTMLElement,
  view: 'Plan' | 'Current work' | 'Tasks' | 'Working Documents',
) {
  fireEvent.click(await within(detail).findByRole('tab', { name: view }));
}

const registrationPanels = {
  preparatory: {
    source: 'Preparatory Project',
    panel: 'New preparatory Project',
  },
  template: {
    source: 'From a template',
    panel: 'Create a Project from a template',
  },
} as const;

/**
 * Where a Project is registered: the form beside the list in the current
 * interface, the creation panel in Clarity, which this opens from the list.
 */
export function registrationForm(
  appInterface: AppInterface,
  projects: HTMLElement,
  kind: keyof typeof registrationPanels,
): HTMLElement {
  const { source, panel } = registrationPanels[kind];
  const open = screen.queryByRole('dialog', { name: panel });
  if (open) return open;
  showProjectList(appInterface, projects);
  fireEvent.click(
    within(projects).getByRole('button', { name: 'New Project' }),
  );
  const chooser = screen.getByRole('dialog', { name: 'New Project' });
  fireEvent.click(within(chooser).getByRole('button', { name: source }));
  return screen.getByRole('dialog', { name: panel });
}

/** The mission space views; the current interface shows these sections at once. */
export function showProjectView(
  appInterface: AppInterface,
  detail: HTMLElement,
  view: 'Plan' | 'Current work' | 'Tasks' | 'Working Documents',
) {
  fireEvent.click(within(detail).getByRole('tab', { name: view }));
}

const languageNames = {
  ro: 'Română',
  ru: 'Русский',
  fr: 'Français',
  en: 'English',
} as const;

/**
 * Chooses the interface language: the floating selector of the current
 * interface, or the four choices of Clarity's user menu, which stays open.
 */
export function chooseInterfaceLanguage(
  appInterface: AppInterface,
  locale: keyof typeof languageNames,
) {
  if (!screen.queryByRole('radio', { name: languageNames[locale] }))
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }));
  fireEvent.click(screen.getByRole('radio', { name: languageNames[locale] }));
}

/** Opens Projects from either shell, including after a visit to Settings. */
export async function navigateToProjects() {
  const nav = await screen.findByRole('navigation', {
    name: 'Primary navigation',
  });
  fireEvent.click(within(nav).getByRole('link', { name: projectsMenuLabel() }));
}

export async function openProjectsSection() {
  await navigateToProjects();
  return screen.findByRole('region', { name: 'Projects' });
}

export async function openCompanyAccessSection() {
  const nav = await screen.findByRole('navigation', {
    name: 'Primary navigation',
  });
  fireEvent.click(within(nav).getByRole('link', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Team & access' }));
  return screen.findByRole('region', {
    name: 'Team & access',
  });
}

export async function openApplicabilityView(
  appInterface: AppInterface,
  projects: HTMLElement,
) {
  fireEvent.click(
    await within(projects).findByRole('tab', { name: 'Applicability' }),
  );
  return screen.findByRole('region', {
    name: 'Mission activity applicability',
  });
}

export async function selectApplicabilityActivity(
  appInterface: AppInterface,
  panel: HTMLElement,
  task: { id: string; title: string },
) {
  const table = await within(panel).findByRole('table');
  const button = within(table).getByRole('button', { name: task.title });
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
}

export async function waitForApplicabilityActivities(
  appInterface: AppInterface,
  panel: HTMLElement,
) {
  const table = await within(panel).findByRole('table', {
    name: 'Mission activity applicability',
  });
  const [first] = await within(table).findAllByRole('button');
  if (!first) throw new Error('Expected an applicable source activity.');
  if (first.getAttribute('aria-expanded') !== 'true') fireEvent.click(first);
}

export async function fillProjectRegistrationDraft(
  appInterface: AppInterface,
  projects: HTMLElement,
  title: string,
) {
  await within(projects).findByRole('button', { name: 'New Project' });
  const form = registrationForm(appInterface, projects, 'preparatory');
  fireEvent.change(
    await within(form).findByRole('textbox', { name: 'Project title' }),
    {
      target: { value: title },
    },
  );
  // The Clarity draft stays in the Projects session while its panel is closed.
  fireEvent.click(within(form).getByRole('button', { name: 'Close' }));
}

/** Clarity names a few switches by their catalogue label, not the bundle's. */
const claritySwitchLabels: Partial<Record<AssignmentBundle, string>> = {
  'document-content-reader': 'Company confidential PDF reader',
};

export async function companyGrantControl(
  appInterface: AppInterface,
  access: HTMLElement,
  {
    member,
    company,
    bundle,
  }: {
    member: { id: string; name: string };
    company: { id: string; name: string };
    bundle: AssignmentBundle;
  },
) {
  if (!screen.queryByRole('dialog', { name: member.name }))
    fireEvent.click(
      await within(access).findByRole('button', { name: member.name }),
    );
  const rights = screen.getByRole('dialog', { name: member.name });
  const selected = within(rights).getByRole('button', { name: company.name });
  if (selected.getAttribute('aria-pressed') !== 'true')
    fireEvent.click(selected);
  return within(rights).findByRole('switch', {
    name: claritySwitchLabels[bundle] ?? bundleLabel(bundle),
  });
}

export async function findActorName(appInterface: AppInterface, name: string) {
  const trigger = await screen.findByRole('button', { name: 'User menu' });
  if (trigger.getAttribute('aria-expanded') !== 'true')
    fireEvent.click(trigger);
  const menu = screen.getByRole('group', { name: 'User menu' });
  return within(menu).findByText(name);
}
