import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  createMissionWorkApi,
  missionWorkProject,
} from '../src/clarity/missions/mission-work.test-fixture';
import { isPhoneLayout, openClarity } from './clarity.fixture';

/**
 * The Clarity heading font (Manrope) draws its space at 0.2em, against about
 * 0.25em for the body font. Bold glyphs with almost no side bearing, such as
 * "n w" or "e C", then read as one word (#1680). A normal word gap is at least
 * this share of the font size.
 */
const minimumWordGap = 0.23;

type WordGap = Readonly<{ text: string; pair: string; gap: number }>;

/**
 * The gap between the words of every text rendered in the Clarity heading
 * font inside `scope`, in em of that text: the distance from the last letter
 * before a space to the first letter after it, on the same line.
 */
async function headingFontWordGaps(scope: Locator): Promise<WordGap[]> {
  return scope.evaluate((root) => {
    const gaps: WordGap[] = [];
    const letter = (node: Text, index: number) => {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      return range.getBoundingClientRect();
    };
    for (const element of [root, ...root.querySelectorAll('*')]) {
      const style = getComputedStyle(element);
      if (!style.fontFamily.startsWith('"Clarity Manrope"')) continue;
      if (element.getClientRects().length === 0) continue;
      for (const node of element.childNodes) {
        if (!(node instanceof Text)) continue;
        const value = node.data;
        for (let index = 1; index < value.length - 1; index += 1) {
          if (value[index] !== ' ') continue;
          if (
            value.charAt(index - 1).trim() === '' ||
            value.charAt(index + 1).trim() === ''
          )
            continue;
          const before = letter(node, index - 1);
          const after = letter(node, index + 1);
          if (Math.abs(before.top - after.top) > 1) continue;
          gaps.push({
            text: value.trim(),
            pair: value.slice(index - 1, index + 2),
            gap: (after.left - before.right) / parseFloat(style.fontSize),
          });
        }
      }
    }
    return gaps;
  });
}

async function serveMissionWork(page: Page) {
  const api = createMissionWorkApi();
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const reply = api.reply({
      method: request.method(),
      url: new URL(request.url()),
      body: request.postDataJSON(),
    });
    if (reply.text !== undefined)
      return route.fulfill({
        status: reply.status,
        contentType: reply.contentType,
        body: reply.text,
      });
    return route.fulfill(
      reply.json === undefined
        ? { status: reply.status }
        : { status: reply.status, json: reply.json },
    );
  });
}

test('keeps a normal space between the words of Clarity mission titles', async ({
  page,
}) => {
  await serveMissionWork(page);
  await openClarity(page, '/#projects');
  await page
    .getByRole('button', { name: new RegExp(missionWorkProject, 'u') })
    .click();
  const mission = page.getByRole('article', { name: missionWorkProject });
  const width = isPhoneLayout(page) ? 390 : 1440;

  for (const [tab, title, capture] of [
    ['Current work', 'Current mission work', 'current-work'],
    ['Working Evidence Cases', 'Working Evidence Cases', 'evidence'],
  ] as const) {
    await mission.getByRole('tab', { name: tab }).click();
    const heading = mission.getByRole('heading', { name: title, exact: true });
    await expect(heading).toBeVisible();
    await heading.scrollIntoViewIfNeeded();

    const gaps = await headingFontWordGaps(mission);
    // The reported titles are measured, with the project title and every
    // other heading of the screen that shares the Clarity heading rule.
    expect(gaps.map((gap) => gap.text)).toEqual(
      expect.arrayContaining([title, missionWorkProject]),
    );
    expect(gaps.filter((gap) => gap.gap < minimumWordGap)).toEqual([]);

    await page.screenshot({
      path: test
        .info()
        .outputPath(`title-word-spacing-${capture}-${width}.png`),
    });
  }
});
