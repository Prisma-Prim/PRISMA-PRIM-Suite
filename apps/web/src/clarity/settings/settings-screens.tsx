import type { ClarityOnlyScreen } from '../clarity-entries';
import { ClarityLanguageSettings } from './ClarityLanguageSettings';
import { useSettingsConsoleCopy } from './settings-console.copy';

/**
 * The Settings destinations that are not App sections, for App to pass as
 * `clarityScreens`: the console's home, which lists the sections, and
 * Language and region, open to every member.
 */
export function useSettingsConsoleScreens(): readonly ClarityOnlyScreen[] {
  const copy = useSettingsConsoleCopy();
  return [
    {
      id: 'settings',
      label: copy.homeLabel,
      description: copy.homeDescription,
      // The console draws its home from the sections the actor may open.
      content: null,
    },
    {
      id: 'language',
      label: copy.languageLabel,
      description: copy.languageDescription,
      content: <ClarityLanguageSettings />,
    },
  ];
}
