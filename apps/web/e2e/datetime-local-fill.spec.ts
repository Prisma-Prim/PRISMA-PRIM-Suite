import { expect, test } from '@playwright/test';

import { canonicalDateTimeLocalValue } from '../src/pricing-configuration/datetime-local-test-helper';

const examples = [
  ['2026-09-26T11:34:00', '2026-09-26T11:34'],
  ['2026-09-26T11:34:27', '2026-09-26T11:34:27'],
  ['2026-09-26T11:34:00.000', '2026-09-26T11:34'],
  ['2026-09-26T11:34:27.000', '2026-09-26T11:34:27'],
];

for (const [input, canonical] of examples) {
  test(`fills ${input} without changing its wall-clock time`, async ({
    page,
  }) => {
    await page.setContent(
      '<label>Effective from <input type="datetime-local" step="1"></label>',
    );
    const field = page.getByLabel('Effective from', { exact: true });

    await field.fill(canonicalDateTimeLocalValue(input));

    await expect(field).toHaveValue(canonical);
    expect(
      await field.evaluate((element) => {
        if (!(element instanceof HTMLInputElement))
          throw new Error('Expected a datetime-local input.');
        return element.valueAsNumber;
      }),
    ).toBe(Date.parse(`${input}Z`));
  });
}
