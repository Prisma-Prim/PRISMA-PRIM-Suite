import type { InterfacePreference } from '../clarity/interface-preference';
import {
  fireEvent,
  screen,
  within,
} from '../test/render-with-interface-locale';

function caseNavigation() {
  return within(
    screen.getByRole('navigation', { name: 'Steps of the Certification Case' }),
  );
}

function caseSectionButton(name: string) {
  const button = caseNavigation()
    .getByText(name, { exact: true })
    .closest('button');
  if (!button)
    throw new Error(`No Certification Case navigation button for ${name}`);
  return button;
}

function escaped(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * The heading of the open Case page. The current page names the Case by its
 * reference. Clarity titles it with the standard, and its accessible
 * description, the header summary, starts with the reference.
 */
export function caseHeading(
  appInterface: InterfacePreference,
  reference: string,
) {
  if (appInterface === 'current')
    return { name: `Certification Case ${reference}` };
  return {
    name: 'Certification Case · ISO 22000:2018',
    description: new RegExp(`^${escaped(reference)} · `, 'u'),
  };
}

/**
 * The dossier register download. Clarity's short header action keeps the full
 * register help as its accessible description.
 */
export function registerPdfDownload(appInterface: InterfacePreference) {
  if (appInterface === 'current')
    return { name: 'Download the dossier register (PDF)' };
  return {
    name: 'Register PDF',
    description:
      'A generated PDF listing every step version and every referenced Document Version of this Case, in the interface language. It is not an official certification body form and replaces none of the signed originals.',
  };
}

/** The current page shows all sections. Clarity opens one at a time. */
export function showCaseSection(
  appInterface: InterfacePreference,
  name: string,
) {
  if (appInterface === 'clarity') {
    const button = caseSectionButton(name);
    if (button.getAttribute('aria-current') !== 'true') fireEvent.click(button);
  }
}

export async function openCaseSection(
  appInterface: InterfacePreference,
  reference: string,
  section: string,
) {
  fireEvent.click(await screen.findByRole('button', { name: reference }));
  await screen.findByRole('heading', caseHeading(appInterface, reference));
  showCaseSection(appInterface, section);
}

export function caseStepState(appInterface: InterfacePreference, name: string) {
  if (appInterface === 'clarity') {
    return within(caseSectionButton(name)).getByText(/.+/, {
      selector: 'small',
    }).textContent;
  }
  const steps = screen.getByRole('list', { name: 'Steps' });
  const label = within(steps).getByText(name, {
    selector: 'strong',
    exact: true,
  });
  return label.closest('li')?.textContent?.replace(name, '').trim();
}

/** Clarity's rail groups the actions of one Stage or of the Audit team. */
export function clarityNextStep() {
  const current = caseNavigation().queryByText('Current step', { exact: true });
  if (!current) return 'None';
  const button = current.closest('button');
  if (!button) throw new Error('Missing the current Case step button');
  const name = within(button).getByText(/.+/, { selector: 'b' }).textContent;
  const state = within(button).getByText(/.+/, {
    selector: 'small',
  }).textContent;
  if (name === 'Stage 1 audit' || name === 'Stage 2 audit') {
    if (state === 'To record') return `${name} plan`;
    if (/^(Planned|Not ready) —/u.test(state ?? '')) return `${name} report`;
    throw new Error(`Unexpected current Stage state: ${state}`);
  }
  if (name === 'Audit team' && state?.startsWith('To decide'))
    return 'Team decision';
  return name === 'Certificate data'
    ? 'Certificate data agreed with the client'
    : name;
}

/** Open a Stage before inspecting its plan, report and sendings together. */
export function caseStage(
  appInterface: InterfacePreference,
  name: 'Stage 1 audit' | 'Stage 2 audit',
) {
  showCaseSection(appInterface, name);
  if (appInterface === 'current') return screen.getByRole('region', { name });
  const plan = screen.getByRole('region', { name: 'Audit plan' });
  if (!plan.parentElement) throw new Error(`Missing ${name} content`);
  return plan.parentElement;
}
