import { expect, test, type Locator } from '@playwright/test';

/**
 * Checks the real field in its feature layout, including inherited action CSS.
 * `minHeight` names a layout's own touch target, such as Clarity's 44 px
 * form controls on a narrow screen.
 */
export async function expectSelectAppearance(
  select: Locator,
  outlineWidth?: string,
  minHeight?: string,
): Promise<void> {
  const trigger = select.and(select.page().getByRole('combobox'));
  await expect(trigger).toBeVisible();
  await expect(trigger).toBeEnabled();
  const layout = await trigger.evaluate((element) => {
    const field = element.closest('.shared-select');
    if (!field) throw new Error('Expected a shared Select field');
    return {
      fieldWidth: field.getBoundingClientRect().width,
      triggerWidth: element.getBoundingClientRect().width,
      rootFontSize: Number.parseFloat(
        getComputedStyle(document.documentElement).fontSize,
      ),
      narrow: window.innerWidth <= 520,
      ink: getComputedStyle(field).color,
    };
  });
  expect(Math.abs(layout.triggerWidth - layout.fieldWidth)).toBeLessThan(1);
  await expect(trigger).toHaveCSS('display', 'grid');
  // Clarity's Company selector has its own geometry (clarity-frame.css): a
  // 40 px field, 44 px touch target on a narrow screen, 10 px radius.
  const clarityCompany =
    (await trigger
      .locator('xpath=ancestor::*[contains(@class, "clarity-company")]')
      .count()) > 0;
  await expect(trigger).toHaveCSS(
    'min-height',
    minHeight ??
      (clarityCompany
        ? layout.narrow
          ? '44px'
          : '40px'
        : `${layout.rootFontSize * (layout.narrow ? 3 : 2.75)}px`),
  );
  await expect(trigger).toHaveCSS(
    'padding-top',
    `${layout.rootFontSize * (clarityCompany ? 0.4 : 0.65)}px`,
  );
  if (!clarityCompany) {
    await expect(trigger).toHaveCSS(
      'padding-right',
      `${layout.rootFontSize * 0.75}px`,
    );
    await expect(trigger).toHaveCSS(
      'padding-left',
      `${layout.rootFontSize * 0.85}px`,
    );
  }
  await expect(trigger).toHaveCSS('border-top-width', '1px');
  await expect(trigger).toHaveCSS(
    'border-top-left-radius',
    clarityCompany ? '10px' : `${layout.rootFontSize * 0.65}px`,
  );
  await expect(trigger).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(trigger).toHaveCSS('color', layout.ink);

  // A harmless key makes keyboard focus visible without opening or choosing.
  await trigger.focus();
  await trigger.press('ArrowLeft');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveCSS('outline-style', 'solid');
  // The focus ring is 2 px inside the Clarity frame (clarity-tokens.css), 3 px outside it.
  const inClarity =
    (await trigger
      .locator('xpath=ancestor::*[contains(@class, "clarity-frame")]')
      .count()) > 0;
  await expect(trigger).toHaveCSS(
    'outline-width',
    outlineWidth ?? (inClarity ? '2px' : '3px'),
  );
  await expect(trigger).toHaveCSS('outline-offset', '2px');
  const id = (await trigger.getAttribute('id'))?.replace(/[^a-z0-9-]/giu, '-');
  if (!id) throw new Error('Expected a labelled Select with an id');
  await trigger.screenshot({
    path: test.info().outputPath(`select-appearance-${id}.png`),
  });
}

/** Wrapped labels stay inside their own row, even in a height-limited menu. */
export async function expectSelectOptionsDoNotOverlap(
  listbox: Locator,
  { requireWrappedOption = false }: { requireWrappedOption?: boolean } = {},
): Promise<void> {
  const options = await listbox.getByRole('option').evaluateAll((elements) =>
    elements.map((element) => {
      const label = element.querySelector(':scope > span');
      if (!label) throw new Error('Expected an option label');
      const row = element.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(label);
      const bounds = text.getBoundingClientRect();
      return {
        label: label.textContent,
        top: row.top,
        bottom: row.bottom,
        textTop: bounds.top,
        textBottom: bounds.bottom,
        textHeight: bounds.height,
        lineHeight: Number.parseFloat(getComputedStyle(label).lineHeight),
      };
    }),
  );
  expect(options.length).toBeGreaterThan(1);
  if (requireWrappedOption)
    expect(
      options.some((option) => option.textHeight > option.lineHeight * 2.5),
    ).toBe(true);
  for (const [index, option] of options.entries()) {
    expect(
      option.textTop,
      option.label ?? 'Option text',
    ).toBeGreaterThanOrEqual(option.top - 0.5);
    expect(
      option.textBottom,
      option.label ?? 'Option text',
    ).toBeLessThanOrEqual(option.bottom + 0.5);
    const next = options[index + 1];
    if (next) expect(option.bottom).toBeLessThanOrEqual(next.top + 0.5);
  }
}
