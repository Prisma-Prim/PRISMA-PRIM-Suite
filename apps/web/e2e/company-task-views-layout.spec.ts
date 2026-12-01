import { expect, test, type Page } from '@playwright/test';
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

async function changeLanguage(page: Page, clarity: boolean, name: string) {
  if (clarity) {
    await page.locator('.clarity-avatar-button').click();
    const radio = page.getByRole('radio', { name, exact: true });
    await radio.check();
    await radio.press('Escape');
    return;
  }

  const phone = isPhoneLayout(page);
  const toggle = page.locator('.production-menu-button');
  if (phone) await toggle.click();
  await selectOption(page.locator('#interface-locale'), { label: name });
  if (phone) await toggle.click();
}

for (const appInterface of ['current', 'clarity']) {
  for (const view of views) {
    test(`${appInterface}: ${view.titles.en} fits in all four languages`, async ({
      page,
    }, info) => {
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

      const path = `/#${view.route}`;
      const clarity = appInterface === 'clarity';
      if (clarity) await openClarity(page, path);
      else await page.goto(path);

      const english = page.getByRole('region', {
        name: view.titles.en,
        exact: true,
      });
      await expect(
        english.getByRole('heading', { name: view.task }),
      ).toBeVisible();

      if (view.route === 'team-tasks') {
        if (clarity && isPhoneLayout(page))
          await english.getByRole('button', { name: 'Show filters' }).click();
        await selectOption(
          english.getByRole('combobox', {
            name: 'Responsibility',
            exact: true,
          }),
          'name',
        );
        await english.getByLabel('Responsible name contains').fill('Ion');
        await english
          .getByLabel('Due from', { exact: true })
          .fill('2000-01-01');
        await english
          .getByLabel('Due through', { exact: true })
          .fill('2099-12-31');
        await english.getByRole('button', { name: 'Apply criteria' }).click();
      }

      for (const { code, name } of languages) {
        await test.step(name, async () => {
          await changeLanguage(page, clarity, name);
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
}
