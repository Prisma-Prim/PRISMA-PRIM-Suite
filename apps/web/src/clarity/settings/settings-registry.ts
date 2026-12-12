import {
  Bot,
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
  },
  {
    destination: 'companies',
    group: 'organisation',
    icon: Building2,
  },
  {
    destination: 'access',
    group: 'organisation',
    icon: UsersRound,
  },
  {
    destination: 'invitations',
    group: 'organisation',
    icon: MailPlus,
  },
  {
    destination: 'sales-stages',
    group: 'commercial',
    icon: Route,
  },
  {
    destination: 'catalogue',
    group: 'commercial',
    icon: ListChecks,
  },
  {
    destination: 'pricing',
    group: 'commercial',
    icon: Percent,
  },
  {
    destination: 'offer-models',
    group: 'commercial',
    icon: FileText,
  },
  {
    destination: 'contract-models',
    group: 'commercial',
    icon: FileSignature,
  },
  {
    destination: 'project-templates',
    group: 'delivery',
    icon: Columns3,
  },
  {
    destination: 'procedure-deadlines',
    group: 'delivery',
    icon: Hourglass,
  },
  {
    destination: 'agent-improvement',
    group: 'delivery',
    icon: Bot,
  },
  {
    destination: 'activity',
    group: 'traceability',
    icon: History,
  },
];
