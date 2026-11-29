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
  await screen.findByRole('heading', {
    name: `Certification Case ${reference}`,
  });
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
