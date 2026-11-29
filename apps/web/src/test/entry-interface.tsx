import { fireEvent, screen } from '@testing-library/react';
import { expect } from 'vitest';
import {
  interfacePreferenceStorageKey,
  type InterfacePreference,
} from '../clarity/interface-preference';

/**
 * Stores the tester choice as an opt-in does, for tests that render
 * `ApplicationRoot`, whose own preference provider reads it. App-level tests
 * use `renderInInterface` instead.
 */
export function storeInterfacePreference(
  appInterface: InterfacePreference,
): void {
  if (appInterface === 'clarity')
    localStorage.setItem(interfacePreferenceStorageKey, 'clarity');
  else localStorage.removeItem(interfacePreferenceStorageKey);
}

const languageControlName =
  /^(Limba interfeței|Язык интерфейса|Langue de l’interface|Interface language)$/u;

export type InterfaceLanguageName =
  'Română' | 'Русский' | 'Français' | 'English';

/**
 * Asserts which interface draws an entry screen: Clarity draws a light page
 * outside the frame that offers the four languages itself; the current
 * interface never mounts Clarity.
 */
export function expectEntryInterface(appInterface: InterfacePreference): void {
  if (appInterface === 'clarity') {
    expect(document.querySelector('main.clarity-page')).not.toBeNull();
    expect(
      screen.getByRole('group', { name: languageControlName }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: languageControlName }),
    ).not.toBeInTheDocument();
    return;
  }
  expect(document.querySelector('.clarity-frame')).toBeNull();
}

/**
 * Chooses the interface language on an entry screen rendered by
 * `ApplicationRoot`: the floating selector, or Clarity's four choices.
 */
export function chooseEntryLanguage(
  appInterface: InterfacePreference,
  language: InterfaceLanguageName,
): void {
  if (appInterface === 'clarity') {
    fireEvent.click(screen.getByRole('radio', { name: language }));
    return;
  }
  fireEvent.click(screen.getByRole('combobox', { name: languageControlName }));
  fireEvent.click(screen.getByRole('option', { name: language }));
}
