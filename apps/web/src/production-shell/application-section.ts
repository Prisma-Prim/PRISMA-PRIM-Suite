import type { ReactNode } from 'react';

/**
 * One authorized section of App's composition. Both interfaces receive the
 * same list: the current shell shows `content`, and the Clarity frame shows
 * what its tab renderer returns for the section.
 */
export interface ApplicationSection {
  id:
    | 'payments'
    | 'payment-proofs'
    | 'invoice-records'
    | 'knowledge-evidence'
    | 'internal-tasks'
    | 'ideas'
    | 'operational-risks'
    | 'documents'
    | 'requests'
    | 'catalogue'
    | 'pricing'
    | 'offer-models'
    | 'contract-models'
    | 'sales-stages'
    | 'project-templates'
    | 'procedure-deadlines'
    | 'projects'
    | 'my-tasks'
    | 'unassigned-tasks'
    | 'blocked-tasks'
    | 'team-tasks'
    | 'clients'
    | 'access'
    | 'companies'
    | 'activity'
    | 'invitations';
  label: string;
  description: string;
  content: ReactNode;
  /**
   * The Clarity screen of this section, composed by App with the same gates,
   * keys and callbacks as `content`. Only the Clarity frame reads it, through
   * the tab renderer of `src/clarity/clarity-entries.ts`.
   */
  clarityContent?: ReactNode;
  /** A fresh read-only view retires requests and rows on section navigation. */
  mountWhenSelected?: true;
  /** Retain the scoped owner after deliberate entry; it owns fresh-return reads. */
  retainAfterSelection?: true;
}

/**
 * These sections render their own focusable destination; the layout wrapper
 * generates no box, so it cannot receive navigation focus.
 */
export const sectionsOwningFocusTarget: ReadonlySet<ApplicationSection['id']> =
  new Set([
    'payments',
    'payment-proofs',
    'invoice-records',
    'knowledge-evidence',
    'internal-tasks',
    'ideas',
    'operational-risks',
    'clients',
    'documents',
    'projects',
    'requests',
    'my-tasks',
    'unassigned-tasks',
    'blocked-tasks',
    'team-tasks',
    'activity',
  ]);
