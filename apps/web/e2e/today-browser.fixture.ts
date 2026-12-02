import { expect, type Page } from '@playwright/test';
import { selectOption } from './select-option';

export const todayInterfaces = ['current', 'clarity'] as const;
export type TodayInterface = (typeof todayInterfaces)[number];

export async function openToday(page: Page, appInterface: TodayInterface) {
  if (appInterface === 'current') {
    await page.goto('/');
    await expect(page.locator('.prisme-shell')).toBeVisible();
  } else {
    await page.goto('/?interface=clarity');
    await expect(page.locator('.clarity-frame')).toBeVisible();
  }
}

export function todayGreeting(page: Page, appInterface: TodayInterface) {
  return appInterface === 'current'
    ? page.getByRole('heading', { name: 'Hello, Ada Ionescu.' })
    : page.getByText('Hello, Ada Ionescu.', { exact: true });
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
  if (appInterface === 'current') {
    const selector = page.getByRole('combobox', {
      name: /^(?:Interface language|Limba interfeței|Язык интерфейса|Langue de l’interface)$/u,
    });
    await selectOption(selector, { value: locale });
    await expect(selector).toBeFocused();
  } else {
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
  }
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}
