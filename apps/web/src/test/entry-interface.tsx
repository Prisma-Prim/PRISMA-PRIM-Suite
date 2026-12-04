import { fireEvent, screen } from '@testing-library/react';
import { expect } from 'vitest';
import type { AppInterface } from './app-interface';

const languageControlName =
  /^(Limba interfeței|Язык интерфейса|Langue de l’interface|Interface language)$/u;

export type InterfaceLanguageName =
  'Română' | 'Русский' | 'Français' | 'English';

/**
 * Asserts that Clarity draws an entry screen: a light page outside the frame
 * that offers the four languages itself.
 */
export function expectEntryInterface(): void {
  expect(document.querySelector('main.clarity-page')).not.toBeNull();
  expect(
    screen.getByRole('group', { name: languageControlName }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('combobox', { name: languageControlName }),
  ).not.toBeInTheDocument();
}

/** Chooses the interface language among Clarity's four choices. */
export function chooseEntryLanguage(
  _appInterface: AppInterface,
  language: InterfaceLanguageName,
): void {
  fireEvent.click(screen.getByRole('radio', { name: language }));
}
