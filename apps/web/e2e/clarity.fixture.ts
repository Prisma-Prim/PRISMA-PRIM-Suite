import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Opens an application path, which every member sees in the Clarity interface
 * (#1548), and waits for the frame.
 */
export async function openClarity(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(clarityJumpField(page)).toBeVisible();
}

/** True at the phone layout (768 px and below), where the bottom bar replaces the left menu. */
export function isPhoneLayout(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1440) <= 768;
}

/** The jump field on desktop and the search icon on phone: the same control. */
export function clarityJumpField(page: Page): Locator {
  return page.getByRole('button', { name: 'Go to a screen' });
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
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await bar.getByRole('button', { name: 'More' }).click();
  await page
    .getByRole('group', { name: 'More screens' })
    .getByRole('link', { name: entry, exact: true })
    .click();
}
