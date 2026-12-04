import { Select } from '../../presentation/Select';
import { useInterfaceLocaleCopy } from '../../localization/interface-locale.copy';
import {
  isInterfaceLocale,
  useInterfaceLocale,
  type InterfaceLocale,
} from '../../localization/interface-locale';

const options: readonly Readonly<{
  value: InterfaceLocale;
  label: string;
}>[] = [
  { value: 'ro', label: 'Română' },
  { value: 'ru', label: 'Русский' },
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' },
];

/**
 * The interface language as a compact select, for the invitation pages where
 * the identity provider's form fills the card.
 */
export function ClarityLocaleSelect() {
  const copy = useInterfaceLocaleCopy();
  const { locale, changeLocale } = useInterfaceLocale();
  return (
    <div className="clarity-locale-select">
      <label htmlFor="interface-locale">{copy.label}</label>
      <Select
        id="interface-locale"
        title={options.find((option) => option.value === locale)?.label}
        value={locale}
        options={options}
        onValueChange={(value) => {
          if (isInterfaceLocale(value)) changeLocale(value);
        }}
      />
    </div>
  );
}
