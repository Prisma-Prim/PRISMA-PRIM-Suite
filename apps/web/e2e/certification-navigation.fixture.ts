import { certificationCaseName } from './certification-case-name';
import { expect, type Locator, type Page } from '@playwright/test';
import { certificationMessages } from '../src/certification/certification.copy';
import { clarityCertificationMessages } from '../src/clarity/certification/clarity-certification.copy';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import { clarityMissionsMessages } from '../src/clarity/missions/clarity-missions.copy';
import { companyContextMessages } from '../src/company/company-context.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { interfaceLocaleMessages } from '../src/localization/interface-locale.copy';
import { resolveMessage } from '../src/localization/messages';
import { projectMessages } from '../src/project/project-localized.copy';
import { gotoFreshDocument } from './clarity.fixture';
import { selectOption } from './select-option';

export const certificationInterfaces = [
  { mode: 'clarity', suffix: ' [Clarity]' },
] as const;

export type CertificationInterface =
  (typeof certificationInterfaces)[number]['mode'];

type CaseLocation = {
  companyId: string;
  projectTitle: string;
  orderReference: string;
};

export async function openCertificationCase(
  page: Page,
  mode: CertificationInterface,
  location: CaseLocation,
  { section, locale = 'en' }: { section: string; locale?: InterfaceLocale },
): Promise<Locator> {
  const company = resolveMessage(
    companyContextMessages,
    locale,
    'activeCompany',
  );
  // A role change still needs a fresh document. Enter at Projects, not
  // Today, and use the case's company picker as the readiness boundary.
  const projectsPath = '/#projects';
  if (new URL(page.url()).hash === '#projects') await page.reload();
  else await gotoFreshDocument(page, projectsPath);
  const companyPicker = page.getByRole('combobox', {
    name: company,
    exact: true,
  });
  if ((await companyPicker.getAttribute('data-value')) !== location.companyId)
    await selectOption(companyPicker, location.companyId);
  await expect(companyPicker).toHaveAttribute('data-value', location.companyId);

  return selectCertificationCase(page, mode, location, section, locale);
}

/** Return to the Projects list and reopen the same Case without changing actors. */
export async function reopenCertificationCase(
  page: Page,
  mode: CertificationInterface,
  location: CaseLocation,
  { section, locale = 'en' }: { section: string; locale?: InterfaceLocale },
): Promise<Locator> {
  const documentStartedAt = await page.evaluate(() => performance.timeOrigin);
  await page
    .getByRole('button', {
      name: resolveMessage(clarityMissionsMessages, locale, 'backToProjects'),
      exact: true,
    })
    .click();
  const reopened = await selectCertificationCase(
    page,
    mode,
    location,
    section,
    locale,
  );
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(
    documentStartedAt,
  );
  return reopened;
}

async function selectCertificationCase(
  page: Page,
  mode: CertificationInterface,
  location: CaseLocation,
  section: string,
  locale: InterfaceLocale,
): Promise<Locator> {
  const projectLabel = resolveMessage(projectMessages, locale, 'title');
  const searchLabel = resolveMessage(projectMessages, locale, 'searchLabel');
  const projects = page.getByRole('region', {
    name: projectLabel,
    exact: true,
  });
  await projects
    .getByRole('searchbox', { name: searchLabel, exact: true })
    .fill(location.projectTitle);
  const rows = projects.getByRole('table', { name: projectLabel, exact: true });
  await rows
    .getByRole('button')
    .filter({
      has: page.getByText(location.projectTitle, { exact: true }),
    })
    .click();
  const title = resolveMessage(certificationMessages, locale, 'title');
  await projects.getByRole('tab', { name: title, exact: true }).click();
  const panel = page.getByRole('tabpanel', { name: title, exact: true });
  await panel
    .getByRole('button', { name: location.orderReference, exact: true })
    .click();
  const article = panel.getByRole('article', {
    name: certificationCaseName(locale, location.orderReference),
  });
  await expect(article).toBeVisible();
  await showCertificationStep(article, mode, section, locale);
  return article;
}

/** Both the step and register buttons live in the Case's navigation. */
export async function showCertificationStep(
  article: Locator,
  mode: CertificationInterface,
  label: string,
  locale: InterfaceLocale = 'en',
) {
  const name = resolveMessage(
    clarityCertificationMessages,
    locale,
    'stepsNavigation',
  );
  const button = article
    .getByRole('navigation', { name, exact: true })
    .getByRole('button')
    .filter({ has: article.page().getByText(label, { exact: true }) });
  if ((await button.getAttribute('aria-current')) !== 'true')
    await button.click();
  await expect(button).toHaveAttribute('aria-current', 'true');
}

/**
 * One Stage of the Case. The current interface shows it as one region named
 * after the Stage; Clarity shows its plan and its report as two regions in the
 * Stage step, so `scope` matches both of them and `plan` only the plan.
 */
export function certificationStageScope(
  article: Locator,
  mode: CertificationInterface,
  stage: 'stage1' | 'stage2',
  locale: InterfaceLocale = 'en',
): { scope: Locator; plan: Locator; heading: Locator } {
  const copy = (
    key: 'stage1Title' | 'stage2Title' | 'stagePlanTitle' | 'stageReportTitle',
  ) => resolveMessage(certificationMessages, locale, key);

  const plan = article.getByRole('region', {
    name: copy('stagePlanTitle'),
    exact: true,
  });
  const report = article.getByRole('region', {
    name: copy('stageReportTitle'),
    exact: true,
  });
  return {
    scope: plan.or(report),
    plan,
    heading: plan.getByRole('heading', {
      name: copy('stagePlanTitle'),
      exact: true,
    }),
  };
}

export async function changeCertificationLocale(
  page: Page,
  mode: CertificationInterface,
  from: InterfaceLocale,
  to: InterfaceLocale,
) {
  const label = resolveMessage(interfaceLocaleMessages, from, 'label');

  const menu = page.getByRole('button', {
    name: resolveMessage(clarityFrameMessages, from, 'userMenu'),
    exact: true,
  });
  await menu.click();
  const option = page
    .getByRole('group', { name: label, exact: true })
    .getByRole('radio')
    .and(page.locator(`input[value="${to}"]`));
  await option.check();
  await page.keyboard.press('Escape');
}
