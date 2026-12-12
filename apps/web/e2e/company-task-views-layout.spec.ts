import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  createClarityTasksApi,
  tasksTitles,
} from '../src/clarity/tasks/clarity-tasks.test-fixture';
import { isPhoneLayout, openClarity } from './clarity.fixture';
import { selectOption } from './select-option';

const languages = [
  { code: 'ro', name: 'Română' },
  { code: 'ru', name: 'Русский' },
  { code: 'fr', name: 'Français' },
  { code: 'en', name: 'English' },
] as const;

const views = [
  {
    route: 'unassigned-tasks',
    task: tasksTitles.participants,
    titles: {
      ro: 'Sarcini neatribuite',
      ru: 'Неназначенные Задачи',
      fr: 'Tâches non attribuées',
      en: 'Unassigned Tasks',
    },
  },
  {
    route: 'blocked-tasks',
    task: tasksTitles.records,
    titles: {
      ro: 'Sarcini blocate',
      ru: 'Заблокированные Задачи',
      fr: 'Tâches bloquées',
      en: 'Blocked Tasks',
    },
  },
  {
    route: 'team-tasks',
    task: tasksTitles.agenda,
    titles: {
      ro: 'Sarcinile echipei',
      ru: 'Задачи команды',
      fr: 'Tâches de l’équipe',
      en: 'Team Tasks',
    },
  },
];

async function changeLanguage(page: Page, name: string) {
  await page.locator('.clarity-avatar-button').click();
  const radio = page.getByRole('radio', { name, exact: true });
  await radio.check();
  await radio.press('Escape');
}

test.beforeEach(async ({ page }) => {
  const api = createClarityTasksApi();
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const reply = api.reply({
      method: request.method(),
      url: new URL(request.url()),
      body: undefined,
    });
    if ('pdf' in reply) throw new Error('Unexpected PDF request');
    return route.fulfill({ status: reply.status, json: reply.json });
  });
});

async function expectFullFocusRing(link: Locator) {
  await expect(link).toBeFocused();
  await expect(link).toHaveCSS('outline', 'rgb(107, 78, 255) solid 2px');
  await expect(link).toHaveCSS('outline-offset', '2px');
  const clearance = await link.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const ring =
      parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    let space = Math.min(
      box.left,
      innerWidth - box.right,
      box.top,
      innerHeight - box.bottom,
    );
    for (
      let parent = element.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      const { overflowX, overflowY } = getComputedStyle(parent);
      const bounds = parent.getBoundingClientRect();
      if (overflowX !== 'visible') {
        const left = bounds.left + parent.clientLeft;
        space = Math.min(
          space,
          box.left - left,
          left + parent.clientWidth - box.right,
        );
      }
      if (overflowY !== 'visible') {
        const top = bounds.top + parent.clientTop;
        space = Math.min(
          space,
          box.top - top,
          top + parent.clientHeight - box.bottom,
        );
      }
    }
    return space - ring;
  });
  expect(
    clearance,
    'space outside the focus ring in CSS pixels',
  ).toBeGreaterThanOrEqual(0);
}

test('keeps the focused Blocked Tasks link fully visible before activation', async ({
  page,
}, info) => {
  await openClarity(page, '/#my-tasks');
  const cases = [{ language: 'Français', blockedTitle: 'Tâches bloquées' }];
  if (isPhoneLayout(page))
    cases.push({ language: 'Русский', blockedTitle: 'Заблокированные Задачи' });
  for (const { language, blockedTitle } of cases) {
    await test.step(language, async () => {
      if (language === 'Русский')
        await page.setViewportSize({ width: 320, height: 740 });
      await changeLanguage(page, language);
      const mine = page.locator('.clarity-tabs a[href="#my-tasks"]');
      const blocked = page.getByRole('link', {
        name: blockedTitle,
        exact: true,
      });
      await mine.click();
      await mine.press('Tab');
      await page.keyboard.press('Tab');
      await expectFullFocusRing(blocked);
      const { width, pageWidth } = await page.evaluate(() => ({
        width: innerWidth,
        pageWidth: document.documentElement.scrollWidth,
      }));
      expect(pageWidth).toBe(width);
      await expect(mine).toHaveAttribute('aria-current', 'page');
      await page.screenshot({
        path: info.outputPath(`blocked-task-focus-${width}.png`),
      });
      await page.keyboard.press('Enter');
      await expect(blocked).toHaveAttribute('aria-current', 'page');
      await expect(
        page.getByRole('region', { name: blockedTitle, exact: true }),
      ).toBeVisible();
    });
  }
});

for (const view of views) {
  test(`clarity: ${view.titles.en} fits in all four languages`, async ({
    page,
  }, info) => {
    const path = `/#${view.route}`;
    await openClarity(page, path);

    const english = page.getByRole('region', {
      name: view.titles.en,
      exact: true,
    });
    await expect(
      english.getByRole('heading', { name: view.task }),
    ).toBeVisible();

    if (view.route === 'team-tasks') {
      if (isPhoneLayout(page))
        await english.getByRole('button', { name: 'Show filters' }).click();
      await selectOption(
        english.getByRole('combobox', {
          name: 'Responsibility',
          exact: true,
        }),
        'name',
      );
      await english.getByLabel('Responsible name contains').fill('Ion');
      await english.getByLabel('Due from', { exact: true }).fill('2000-01-01');
      await english
        .getByLabel('Due through', { exact: true })
        .fill('2099-12-31');
      await english.getByRole('button', { name: 'Apply criteria' }).click();
    }

    for (const { code, name } of languages) {
      await test.step(name, async () => {
        await changeLanguage(page, name);
        const region = page.getByRole('region', {
          name: view.titles[code],
          exact: true,
        });
        await expect(
          region.getByRole('heading', { name: view.task }),
        ).toBeVisible();
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const { viewport, scrollWidth } = await page.evaluate(() => ({
          viewport: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
        }));
        expect
          .soft(scrollWidth, `${name} page width`)
          .toBeLessThanOrEqual(viewport);
        if (code === 'ru')
          await page.screenshot({
            path: info.outputPath(`${view.route}.png`),
            fullPage: true,
          });
      });
    }
  });
}
