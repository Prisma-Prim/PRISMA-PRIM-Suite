import { expect, type Locator, type Page } from '@playwright/test';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';

/**
 * Opens an application path in the Clarity interface the way a tester does:
 * with the `interface=clarity` opt-in parameter, which the page stores for
 * every later load in this browser context and removes from the URL.
 */
export async function openClarity(
  page: Page,
  path = '/',
  locale: InterfaceLocale = 'en',
): Promise<void> {
  const url = new URL(path, 'http://application.invalid');
  const separator = url.search ? '&' : '?';
  await page.goto(
    `${url.pathname}${url.search}${separator}interface=clarity${url.hash}`,
  );
  await expect(clarityJumpField(page, locale)).toBeVisible();
}

/** True at the phone layout (768 px and below), where the bottom bar replaces the left menu. */
export function isPhoneLayout(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1440) <= 768;
}

/** The jump field on desktop and the search icon on phone: the same control. */
export function clarityJumpField(
  page: Page,
  locale: InterfaceLocale = 'en',
): Locator {
  return page.getByRole('button', {
    name: resolveMessage(clarityFrameMessages, locale, 'jumpOpen'),
  });
}

/**
 * Opens a Clarity entry from the left menu on desktop, or from the bottom bar
 * and its More panel on phone.
 */
export async function openClarityEntry(page: Page, entry: string) {
  if (!isPhoneLayout(page)) {
    await page
      .getByRole('navigation', { name: 'Primary navigation' })
      .getByRole('link', { name: entry, exact: true })
      .click();
    return;
  }
  const bar = page.getByRole('navigation', { name: 'Quick navigation' });
  const direct = bar.getByRole('link', { name: entry, exact: true });
  const more = bar.getByRole('button', { name: 'More' });
  const panel = page.getByRole('group', { name: 'More screens' });
  const inMore = panel.getByRole('link', { name: entry, exact: true });
  // The bar lists its links once access is read, and an entry can arrive in
  // the bar or in the More panel after the page loads: look in both until
  // it shows.
  await expect
    .poll(
      async () => {
        if (await direct.isVisible()) {
          await direct.click();
          return true;
        }
        if (!(await panel.isVisible()) && (await more.isVisible()))
          await more.click();
        if (await inMore.isVisible()) {
          await inMore.click();
          return true;
        }
        return false;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
}
