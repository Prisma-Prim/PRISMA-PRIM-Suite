import type { ProjectStatus } from './project-lifecycle-response';

export type ProjectStatusTone =
  'neutral' | 'success' | 'warning' | 'info' | 'danger';

/** The `/ui-baseline` Status pill tone of each status. */
export const projectStatusTones = {
  preparatory: 'neutral',
  active: 'success',
  on_hold: 'warning',
  completed: 'info',
  cancelled: 'danger',
} as const satisfies Record<ProjectStatus, ProjectStatusTone>;
