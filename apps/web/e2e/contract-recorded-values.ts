import {
  selectContractLanguage,
  type ContractInterface,
} from './contract-navigation.fixture';
import { type Page } from '@playwright/test';
import { type InterfaceLocale } from '../src/localization/interface-locale';

export async function chooseContractLocale(
  page: Page,
  current: InterfaceLocale,
  target: InterfaceLocale,
  mode: ContractInterface = 'clarity',
) {
  return selectContractLanguage(page, mode, target);
}
