import { useId } from 'react';
import {
  interfaceLocales,
  useInterfaceLocale,
} from '../../localization/interface-locale';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityCard } from '../components/ClarityCard';
import {
  settingsLanguages,
  useSettingsConsoleCopy,
} from './settings-console.copy';

/** A fixed example, so the preview shows only how the language writes it. */
const exampleDate = '2026-11-30T00:00:00.000Z';
const exampleNumber = 41200.5;

/**
 * Language and region (EX-258): the interface language through the same
 * preference as the user menu, with dates and numbers written for it.
 */
export function ClarityLanguageSettings() {
  const copy = useSettingsConsoleCopy();
  const optionId = useId();
  const { locale, changeLocale, formatDate, formatNumber } =
    useInterfaceLocale();
  return (
    <ClarityCard>
      <fieldset className="clarity-settings-languages">
        <legend>{copy.languageChoice}</legend>
        <p className="clarity-settings-hint">{copy.languageSynced}</p>
        <div className="clarity-settings-language-options">
          {interfaceLocales.map((language) => {
            const { name, subtitle } = settingsLanguages[language];
            const nameId = `${optionId}-${language}`;
            const subtitleId = `${nameId}-subtitle`;
            return (
              <label key={language}>
                <input
                  type="radio"
                  name="clarity-settings-language"
                  value={language}
                  checked={locale === language}
                  aria-labelledby={nameId}
                  aria-describedby={subtitleId}
                  onChange={() => changeLocale(language)}
                />
                <span className="clarity-settings-cell-stack">
                  <span className="clarity-settings-language-name">
                    <span id={nameId} lang={language}>
                      {name}
                    </span>
                    {language === 'ro' && (
                      <ClarityBadge tone="neutral">
                        {copy.languageDefault}
                      </ClarityBadge>
                    )}
                  </span>
                  <small id={subtitleId} lang={language}>
                    {subtitle}
                  </small>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <dl className="clarity-settings-formats">
        <dt>{copy.languageFormats}</dt>
        <dd>{`${formatDate(exampleDate)} · ${formatNumber(exampleNumber)}`}</dd>
        <dd className="clarity-settings-hint">{copy.languageFormatsHint}</dd>
      </dl>
    </ClarityCard>
  );
}
