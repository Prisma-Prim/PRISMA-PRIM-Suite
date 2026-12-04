import { certificationMessages } from '../src/certification/certification.copy';
import { clarityCertificationMessages } from '../src/clarity/certification/clarity-certification.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { formatMessage, resolveMessage } from '../src/localization/messages';

function escaped(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * The accessible name of an open Certification Case page, in either interface:
 * the current one names the Case by its reference, Clarity by its standard.
 */
export function certificationCaseName(
  locale: InterfaceLocale,
  reference: string,
): RegExp {
  const current = formatMessage(
    resolveMessage(certificationMessages, locale, 'caseHeading'),
    { reference },
  );
  const clarity = formatMessage(
    resolveMessage(clarityCertificationMessages, locale, 'caseTitle'),
    {
      standard: resolveMessage(certificationMessages, locale, 'standardValue'),
    },
  );
  return new RegExp(`^(?:${escaped(current)}|${escaped(clarity)})$`, 'u');
}
