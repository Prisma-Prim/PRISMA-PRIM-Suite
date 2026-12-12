import { acceptanceApiOrigin } from './acceptance-servers.mjs';
import {
  type MissionInterface,
  chooseMissionCompany,
  missionProjectRows,
  missionProjects,
  openMissionInterface,
  openMissionSection,
  selectMissionView,
} from './clarity.fixture';
import type { Page } from '@playwright/test';
export const origin = `${acceptanceApiOrigin}/api`;
export const ada = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'local-demonstration-user',
  'x-test-display-name': 'Ada Ionescu',
  'x-test-email': 'ada@example.test',
};
export const owner = {
  ...ada,
  'x-test-external-subject': 'workspace-owner',
  'x-test-display-name': 'Workspace Owner',
  'x-test-email': 'owner@example.test',
};
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected public response');
  return Object.fromEntries(Object.entries(value));
}
export function text(value: unknown) {
  if (typeof value !== 'string' || !value)
    throw new Error('Expected public identity');
  return value;
}
export function objects(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Expected source activities');
  const rows: unknown[] = value;
  return rows.map(object);
}
export async function openProject(
  page: Page,
  companyId: string,
  title: string,
  mode: MissionInterface,
) {
  await openMissionInterface(page, mode);
  await chooseMissionCompany(page, mode, companyId);
  await openMissionSection(page, mode, 'Projects');
  const projects = missionProjects(page, mode);
  await projects.getByRole('searchbox', { name: 'Find Projects' }).fill(title);
  await missionProjectRows(projects, mode)
    .getByRole('button', { name: new RegExp(title, 'u') })
    .click();
  await selectMissionView(projects, mode, 'Applicability');
}
