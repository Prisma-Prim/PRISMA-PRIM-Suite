import {
  alertKey,
  hasFailure,
  readPages,
  readFuzzTriage,
  resolveFuzzAlerts,
} from './fuzz-triage.mjs';
import { nightsInComment } from './nightly-ui-chaos-report.mjs';

const SOURCES = [
  {
    name: 'Nightly fuzz',
    workflow: 'nightly-fuzz.yml',
    job: /^fuzz \((?<target>[^)]+)\)$/u,
  },
  {
    name: 'Nightly UI chaos',
    workflow: 'nightly-ui-chaos.yml',
    job: /^chaos \((?<target>[^)]+)\)$/u,
  },
];

async function jobEvidence(get, source, range) {
  const runs = await readPages(
    get,
    'actions/workflows/' +
      source.workflow +
      '/runs?branch=main&created=' +
      encodeURIComponent(range),
    'workflow_runs',
  );
  const jobs = new Map();
  for (const { id: runId } of runs) {
    const attempts = await readPages(
      get,
      'actions/runs/' + runId + '/jobs?filter=all',
      'jobs',
    );
    for (const job of attempts) {
      const target = source.job.exec(job.name)?.groups.target;
      if (target) jobs.set(job.id, { ...job, runId, target });
    }
  }
  const alerts = new Set(
    [...jobs.values()]
      .filter(hasFailure)
      .map(({ runId, target }) => alertKey(source.workflow, runId, target)),
  );
  let duration = 0;
  let unmeasuredJobs = 0;
  for (const job of jobs.values()) {
    const seconds =
      (Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000;
    if (Number.isFinite(seconds) && seconds >= 0) duration += seconds;
    else if (job.conclusion !== 'skipped') unmeasuredJobs += 1;
  }
  return { alerts, duration, unmeasuredJobs };
}

async function available(read) {
  try {
    return await read();
  } catch {
    return null;
  }
}

function renderOutcomes(alerts, triage) {
  if (triage === null) return ['unavailable', 'unavailable', 'unavailable'];
  const outcomes = {
    'product-defect': new Set(),
    'false-alert': new Set(),
    untriaged: new Set(),
  };
  for (const { result, reference } of resolveFuzzAlerts(
    alerts,
    triage,
  ).values()) {
    outcomes[result].add(reference);
  }
  return Object.values(outcomes).map((entries) => entries.size);
}

export async function weeklyFuzzSummary(get, range, repoUrl) {
  const [triage, ...jobs] = await Promise.all([
    available(async () => {
      const inspections = await readPages(
        get,
        'issues?labels=weekly-inspection&state=open',
      );
      const inspection = inspections
        .filter((issue) => !issue.pull_request)
        .sort((a, b) => a.number - b.number)[0];
      return readFuzzTriage(get, range.split('..')[0], {
        inspection,
        nightsInComment,
      });
    }),
    ...SOURCES.map((source) =>
      available(() => jobEvidence(get, source, range)),
    ),
  ]);
  return [
    '## Nightly fuzz summary',
    '',
    '| Workflow | Confirmed product defects | Confirmed false alerts | Untriaged alerts | Matrix runner minutes |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...SOURCES.map(({ name, workflow }, index) => {
      const source =
        '[' + name + '](' + repoUrl + '/actions/workflows/' + workflow + ')';
      const evidence = jobs[index];
      if (!evidence)
        return (
          '| ' +
          source +
          ' | unavailable | unavailable | unavailable | unavailable |'
        );
      const { alerts, duration, unmeasuredJobs } = evidence;
      const outcomes = renderOutcomes(alerts, triage).join(' | ');
      const minutes = (duration / 60).toFixed(1);
      const measured =
        unmeasuredJobs > 0
          ? minutes + ' measured (' + unmeasuredJobs + ' unavailable)'
          : minutes;
      return '| ' + source + ' | ' + outcomes + ' | ' + measured + ' |';
    }),
    '',
    'Runner minutes sum GitHub Actions start/end timestamps for unique matrix job IDs of runs created on main in the report window, including runner time spent on real reruns. Reporting jobs outside the matrix are excluded. Outcomes group failed attempts by workflow run and matrix target, and group exact replays or triaged repeats that cite the same issue. An untriaged failure may be in the harness. Only an explicit disposition in an authorized issue or comment counts as confirmed.',
    '',
    'Triage in the current inspection or a fuzz-found issue with a line such as <code>&lt;!-- fuzz-triage: nightly-ui-chaos 1234 certification-journey false-alert #567 --&gt;</code>. Use <code>product-defect</code> for a confirmed bug. Use the same reference for reports of the same confirmed cause.',
  ];
}
