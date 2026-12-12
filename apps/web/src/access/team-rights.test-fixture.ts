import { fireEvent, screen, within } from '@testing-library/react';
import { expect } from 'vitest';
import { assignmentBundleCases } from './company-assignment-localization.test-fixtures';

export async function openMemberRights(
  memberName: string,
  companyName: string,
) {
  fireEvent.click(await screen.findByRole('button', { name: memberName }));
  const company = within(screen.getByRole('dialog')).getByRole('button', {
    name: companyName,
  });
  fireEvent.click(company);
  expect(company).toHaveAttribute('aria-pressed', 'true');
}

export function rightSwitch(bundle: string) {
  const match = assignmentBundleCases.find((item) => item.value === bundle);
  if (!match) throw new Error(`Missing rights fixture: ${bundle}`);
  return screen.getByRole('switch', { name: match.labels.en });
}

export function rightDetails(control: HTMLElement) {
  const item = control.closest('li');
  if (!item) throw new Error('Expected the right in a list item');
  return within(item);
}

/** Read the live server state before requesting either transition. */
export function changeRight(control: HTMLElement, action: 'grant' | 'revoke') {
  expect(control).toHaveAttribute('aria-checked', String(action === 'revoke'));
  expect(control).toHaveAttribute('aria-disabled', 'false');
  fireEvent.click(control);
}

/** A granted Company Context has no captured version. */
export function expectRight(
  control: HTMLElement,
  version: string | null | false,
) {
  expect(control).toHaveAttribute('aria-checked', String(version !== false));
  if (version)
    expect(control).toHaveAccessibleDescription(
      `Granted — captured version ${version}`,
    );
  else expect(control).not.toHaveAttribute('aria-describedby');
}
