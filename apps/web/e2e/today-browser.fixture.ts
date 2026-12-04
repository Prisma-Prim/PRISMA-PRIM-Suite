import { expect, type Page } from '@playwright/test';
import { gotoFreshDocument } from './clarity.fixture';

export const todayInterfaces = ['clarity'] as const;
export type TodayInterface = (typeof todayInterfaces)[number];

export async function openToday(page: Page) {
  await gotoFreshDocument(page, '/');
  await expect(page.locator('.clarity-frame')).toBeVisible();
}

export function todayGreeting(page: Page) {
  return page.getByText('Hello, Ada Ionescu.', { exact: true });
}

const languages = {
  ro: 'Română',
  ru: 'Русский',
  fr: 'Français',
  en: 'English',
};

export async function chooseTodayLanguage(
  page: Page,
  appInterface: TodayInterface,
  locale: keyof typeof languages,
) {
  const menu = page.getByRole('button', {
    name: /^(?:User menu|Meniul utilizatorului|Меню пользователя|Menu de l’utilisateur)$/u,
  });
  await menu.press('Enter');
  const language = page.getByRole('radio', {
    name: languages[locale],
    exact: true,
  });
  await language.press('Space');
  await expect(language).toBeChecked();
  await language.press('Escape');
  await expect(menu).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}
