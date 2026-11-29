import { describe, expect, it } from 'vitest';

import {
  canonicalDateTimeLocalValue,
  formatDateTimeLocalValue,
} from './datetime-local-test-helper';

describe('canonicalDateTimeLocalValue', () => {
  it.each([
    {
      input: '2026-09-26T11:34:00',
      canonical: '2026-09-26T11:34',
    },
    {
      input: '2026-09-26T11:34:27',
      canonical: '2026-09-26T11:34:27',
    },
    {
      input: '2026-09-26T11:34:00.000',
      canonical: '2026-09-26T11:34',
    },
    {
      input: '2026-09-26T11:34:27.000',
      canonical: '2026-09-26T11:34:27',
    },
  ])(
    'produces the canonical fill value for $input without changing its instant',
    ({ input, canonical }) => {
      const field = document.createElement('input');
      field.type = 'datetime-local';
      field.step = '1';

      const fillValue = canonicalDateTimeLocalValue(input);
      field.value = fillValue;

      expect(fillValue).toBe(canonical);
      expect(new Date(field.value).getTime()).toBe(new Date(input).getTime());
    },
  );
});

describe('formatDateTimeLocalValue', () => {
  it.each([
    ['2026-09-26T22:34:00Z', '2026-09-27T00:34'],
    ['2026-09-26T22:34:27Z', '2026-09-27T00:34:27'],
    ['2026-09-26T22:34:00.456Z', '2026-09-27T00:34'],
    ['2026-09-26T22:34:27.456Z', '2026-09-27T00:34:27'],
  ])('formats %s for a browser at UTC+02:00', (instant, expected) => {
    const field = document.createElement('input');
    field.type = 'datetime-local';
    field.step = '1';

    const fillValue = formatDateTimeLocalValue(Date.parse(instant), -120);
    field.value = fillValue;

    expect(fillValue).toBe(expected);
    expect(field.valueAsNumber).toBe(Date.parse(`${expected}Z`));
  });
});
