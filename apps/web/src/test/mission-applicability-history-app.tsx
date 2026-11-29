import type { InterfacePreference } from '../clarity/interface-preference';
import { renderInInterface } from './app-interface';
import {
  openApplicabilityView,
  selectApplicabilityActivity,
} from './project-interface';
import { InterfaceLocaleSelect } from '../localization/InterfaceLocaleSelect';
import { StrictMode } from 'react';
import { fireEvent, screen, within } from './render-with-interface-locale';
import { App } from '../App';
import { deterministicBrowserIdentity } from '../access-composition';
import {
  actor,
  project,
  installParentServer,
} from './mission-applicability-app-fixture';
import {
  distantDecisionFixture,
  historyActivity,
} from './mission-applicability-history-fixture';
/** Clarity lists the activities; the history shows once one is selected. */
export async function selectFirstHistoryActivity(
  appInterface: InterfacePreference,
  panel: HTMLElement,
) {
  if (appInterface !== 'clarity') return;
  const first = historyActivity(0);
  await selectApplicabilityActivity(appInterface, panel, {
    id: first.taskId,
    title: first.title,
  });
}

export async function openDistantHistory({
  appInterface,
  override = async () => undefined,
  readActor = () => actor,
  beforeOpen,
}: {
  appInterface: InterfacePreference;
  override?: Parameters<typeof installParentServer>[1];
  readActor?: () => unknown;
  /** Runs with the Projects section before the Project opens. */
  beforeOpen?: (projects: HTMLElement) => Promise<void>;
}) {
  const fixture = distantDecisionFixture();
  installParentServer(readActor, async (path, init, url) => {
    const overridden = await override(path, init, url);
    if (overridden) return overridden;
    if (path.endsWith('/mission-applicability/history')) {
      const before = url.searchParams.get('beforeRevision');
      return Response.json(
        fixture.page(before === null ? undefined : Number(before)),
      );
    }
    if (path.endsWith('/mission-applicability'))
      return Response.json(fixture.current);
    return undefined;
  });
  const view = renderInInterface(
    appInterface,
    <StrictMode>
      <InterfaceLocaleSelect />
      <App identity={deterministicBrowserIdentity()} />
    </StrictMode>,
  );
  const projects = await screen.findByRole('region', { name: 'Projects' });
  await beforeOpen?.(projects);
  fireEvent.click(
    await within(projects).findByRole('button', {
      name: new RegExp(project.title),
    }),
  );
  const panel = await openApplicabilityView(appInterface, projects);
  await selectFirstHistoryActivity(appInterface, panel);
  const history = await within(panel).findByRole('region', {
    name: 'Project-wide applicability history',
  });
  await within(history).findByRole('article', {
    name: 'Proposal corrected — Version 60',
  });
  const approval = within(panel).getByRole('article', {
    name: 'Approved exclusion — Version 30',
  });
  const inspect = within(approval).getByRole('button', {
    name: 'Inspect referenced fact: Decision on proposal — Version 30',
  });
  return { view, panel, history, inspect, projects, fixture };
}
