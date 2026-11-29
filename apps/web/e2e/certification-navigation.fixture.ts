import { expect, type Locator, type Page } from '@playwright/test';
import { certificationMessages } from '../src/certification/certification.copy';
import { clarityCertificationMessages } from '../src/clarity/certification/clarity-certification.copy';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import { companyContextMessages } from '../src/company/company-context.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { interfaceLocaleMessages } from '../src/localization/interface-locale.copy';
import { formatMessage, resolveMessage } from '../src/localization/messages';
import { projectMessages } from '../src/project/project-localized.copy';
import { isPhoneLayout, openClarity } from './clarity.fixture';
import { selectOption } from './select-option';

export const certificationInterfaces = [
  { mode: 'current', suffix: '' },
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
  const narrow = isPhoneLayout(page);
  const menu = page.locator('.production-menu-button');
  if (mode === 'clarity') await openClarity(page, '/', locale);
  else {
    await page.goto('/?interface=current');
    if (narrow) await menu.click();
  }
  const companyPicker = page.getByRole('combobox', {
    name: company,
    exact: true,
  });
  await selectOption(companyPicker, location.companyId);
  await expect(companyPicker).toHaveAttribute('data-value', location.companyId);

  const projectLabel = resolveMessage(projectMessages, locale, 'title');
  const searchLabel = resolveMessage(projectMessages, locale, 'searchLabel');
  if (mode === 'clarity') await page.goto('/#projects');
  else {
    if (narrow) {
      await menu.click();
      await menu.click();
    }
    await page.locator('nav a[href="#projects"]').click();
  }
  const projects =
    mode === 'clarity'
      ? page.getByRole('region', { name: projectLabel, exact: true })
      : page.locator('.project-workspace');
  await projects
    .getByRole('searchbox', { name: searchLabel, exact: true })
    .fill(location.projectTitle);
  const rows =
    mode === 'clarity'
      ? projects.getByRole('table', { name: projectLabel, exact: true })
      : projects.getByRole('list', { name: projectLabel, exact: true });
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
    name: formatMessage(
      resolveMessage(certificationMessages, locale, 'caseHeading'),
      {
        reference: location.orderReference,
      },
    ),
    exact: true,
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
  if (mode === 'current') return;
  const name = resolveMessage(
    clarityCertificationMessages,
    locale,
    'stepsNavigation',
  );
  const button = article
    .getByRole('navigation', { name, exact: true })
    .getByRole('button')
    .filter({ has: article.page().getByText(label, { exact: true }) });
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
  if (mode === 'current') {
    const name = copy(stage === 'stage1' ? 'stage1Title' : 'stage2Title');
    const region = article.getByRole('region', { name, exact: true });
    return {
      scope: region,
      plan: region,
      heading: article.getByRole('heading', { name, exact: true }),
    };
  }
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
  if (mode === 'current') {
    await selectOption(
      page.getByRole('combobox', { name: label, exact: true }),
      to,
    );
    return;
  }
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
