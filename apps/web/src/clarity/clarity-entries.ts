import type { MouseEventHandler, ReactNode } from 'react';
import {
  Briefcase,
  Building2,
  Files,
  Lightbulb,
  ListChecks,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { ApplicationSection } from '../production-shell/application-section';
import { settingsTabs } from './settings/settings-tabs';

export type ClarityEntryId =
  | 'today'
  | 'deals'
  | 'clients'
  | 'missions'
  | 'tasks'
  | 'documents'
  | 'finance'
  | 'improvement'
  | 'settings';

/**
 * Destinations only the Clarity interface has, composed by App and passed to
 * the frame as `clarityScreens`: the current interface never shows them.
 */
export type ClarityOnlyDestinationId = 'settings' | 'language';

/** Every destination the frame shows: Today's overview, App's sections and Clarity-only screens. */
export type ClarityDestinationId =
  'overview' | ApplicationSection['id'] | ClarityOnlyDestinationId;

/**
 * What App composed for one destination, as its tab renderer receives it:
 * `content` is the current interface's component and `clarityContent` the
 * Clarity screen a slice composed next to it in App.
 */
export type ClarityScreen = Omit<ApplicationSection, 'id'> & {
  id: ClarityDestinationId;
};

/** A destination only Clarity shows, with no current-interface component. */
export type ClarityOnlyScreen = Readonly<{
  id: ClarityOnlyDestinationId;
  label: string;
  description: string;
  clarityContent: ReactNode;
}>;

/** One offered view of an entry, as a screen that draws its own views receives it. */
export type ClarityView = Readonly<{
  id: ClarityDestinationId;
  label: string;
  description: string;
  href: string;
}>;

/** The offered views of the entry a screen belongs to. */
export type ClarityEntryViews = Readonly<{
  views: readonly ClarityView[];
  /** Follows a view link through the frame: history, focus and the protected-write hold. */
  onNavigate: MouseEventHandler<HTMLAnchorElement>;
}>;

/**
 * Renders one tab's screen. The frame keeps the screen title, the tab row,
 * mounting, hidden sections, focus and the protected-write hold. An entry
 * whose screens draw their own views receives them as `entry`.
 */
export type ClarityTabRenderer = (
  screen: ClarityScreen,
  entry: ClarityEntryViews,
) => ReactNode;

/** A tab no slice replaced yet shows the current interface's component. */
export const renderCurrentScreen: ClarityTabRenderer = (screen) =>
  screen.content;

/** A migrated tab shows the Clarity screen App composed as `clarityContent`. */
export const renderClarityScreen: ClarityTabRenderer = (screen) =>
  screen.clarityContent;

export type ClarityTab = Readonly<{
  destination: ClarityDestinationId;
  render: ClarityTabRenderer;
}>;

export type ClarityEntry = Readonly<{
  id: ClarityEntryId;
  /** Primary entries come first; secondary ones are set apart below them. */
  group: 'primary' | 'secondary';
  icon: LucideIcon;
  /**
   * `screen`: the entry's screens draw their own list of views and their
   * header, from the views the frame hands their renderer; the frame shows
   * only the entry title. By default the frame draws the row of views.
   */
  viewNavigation?: 'frame' | 'screen';
  /** In display order; the first authorized tab is the entry's landing view. */
  tabs: readonly ClarityTab[];
}>;

/**
 * The one table from App's authorized composition to the Clarity menu: an
 * entry appears only when App offers at least one of its destinations, and
 * each offered destination is one tab. A slice replaces only its own tab's
 * `render` here; see README.md.
 */
export const clarityEntries = [
  {
    id: 'today',
    group: 'primary',
    icon: Sun,
    tabs: [{ destination: 'overview', render: renderClarityScreen }],
  },
  {
    id: 'deals',
    group: 'primary',
    icon: Briefcase,
    tabs: [{ destination: 'requests', render: renderClarityScreen }],
  },
  {
    id: 'clients',
    group: 'primary',
    icon: Building2,
    tabs: [{ destination: 'clients', render: renderClarityScreen }],
  },
  {
    id: 'missions',
    group: 'primary',
    icon: ShieldCheck,
    tabs: [{ destination: 'projects', render: renderClarityScreen }],
  },
  {
    id: 'tasks',
    group: 'primary',
    icon: ListChecks,
    tabs: [
      { destination: 'my-tasks', render: renderClarityScreen },
      { destination: 'unassigned-tasks', render: renderClarityScreen },
      { destination: 'blocked-tasks', render: renderClarityScreen },
      { destination: 'team-tasks', render: renderClarityScreen },
      { destination: 'internal-tasks', render: renderClarityScreen },
    ],
  },
  {
    id: 'documents',
    group: 'primary',
    icon: Files,
    tabs: [
      { destination: 'documents', render: renderClarityScreen },
      { destination: 'knowledge-evidence', render: renderClarityScreen },
    ],
  },
  {
    id: 'finance',
    group: 'primary',
    icon: Wallet,
    tabs: [
      { destination: 'invoice-records', render: renderClarityScreen },
      { destination: 'payments', render: renderClarityScreen },
      { destination: 'payment-proofs', render: renderClarityScreen },
    ],
  },
  {
    id: 'improvement',
    group: 'secondary',
    icon: Lightbulb,
    tabs: [
      { destination: 'ideas', render: renderClarityScreen },
      { destination: 'operational-risks', render: renderClarityScreen },
    ],
  },
  {
    id: 'settings',
    group: 'secondary',
    icon: SlidersHorizontal,
    // The Settings console draws its own list of sections (#1546). Its
    // sections are registered in settings/settings-registry.ts, not here.
    viewNavigation: 'screen',
    tabs: settingsTabs,
  },
] as const satisfies readonly ClarityEntry[];

/** The entries the phone bottom bar shows; every other one is under More. */
export const clarityPhoneEntries: ReadonlySet<ClarityEntryId> = new Set([
  'today',
  'deals',
  'tasks',
  'documents',
]);
