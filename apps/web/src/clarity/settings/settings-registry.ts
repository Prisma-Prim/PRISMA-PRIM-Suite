import {
  Building2,
  Columns3,
  FileSignature,
  FileText,
  History,
  Hourglass,
  Languages,
  ListChecks,
  MailPlus,
  Percent,
  Route,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { ClarityDestinationId } from '../clarity-entries';
import type { SettingsGroup } from './settings-console.copy';

export type SettingsSection = Readonly<{
  destination: ClarityDestinationId;
  group: SettingsGroup;
  icon: LucideIcon;
  /**
   * `clarity`: the Clarity screen App composed as `clarityContent`, under the
   * console's section title. `current`: the current interface's component,
   * with its own title, until the slice that migrates the section switches it.
   */
  screen: 'clarity' | 'current';
}>;

/** The console's groups, in display order. */
export const settingsGroups: readonly SettingsGroup[] = [
  'you',
  'organisation',
  'commercial',
  'delivery',
  'traceability',
];

/**
 * The Settings console's sections in display order. To add a section, add
 * one row here: the console lists it under its group for the actors App
 * offers it to, and shows its screen. See README.md, "Settings".
 */
export const settingsSections: readonly SettingsSection[] = [
  {
    destination: 'language',
    group: 'you',
    icon: Languages,
    screen: 'clarity',
  },
  {
    destination: 'companies',
    group: 'organisation',
    icon: Building2,
    screen: 'clarity',
  },
  {
    destination: 'access',
    group: 'organisation',
    icon: UsersRound,
    screen: 'clarity',
  },
  {
    destination: 'invitations',
    group: 'organisation',
    icon: MailPlus,
    screen: 'clarity',
  },
  {
    destination: 'sales-stages',
    group: 'commercial',
    icon: Route,
    screen: 'clarity',
  },
  {
    destination: 'catalogue',
    group: 'commercial',
    icon: ListChecks,
    screen: 'clarity',
  },
  {
    destination: 'pricing',
    group: 'commercial',
    icon: Percent,
    screen: 'clarity',
  },
  {
    destination: 'offer-models',
    group: 'commercial',
    icon: FileText,
    screen: 'clarity',
  },
  {
    destination: 'contract-models',
    group: 'commercial',
    icon: FileSignature,
    screen: 'clarity',
  },
  {
    destination: 'project-templates',
    group: 'delivery',
    icon: Columns3,
    screen: 'clarity',
  },
  {
    destination: 'procedure-deadlines',
    group: 'delivery',
    icon: Hourglass,
    screen: 'clarity',
  },
  {
    destination: 'activity',
    group: 'traceability',
    icon: History,
    screen: 'clarity',
  },
];
