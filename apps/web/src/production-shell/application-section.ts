import type { ReactNode } from 'react';

/**
 * One authorized section of App's composition. The Clarity frame shows what
 * its tab renderer returns for the section.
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
    | 'agent-improvement'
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
  /** The screen the frame shows for this section. */
  content: ReactNode;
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
