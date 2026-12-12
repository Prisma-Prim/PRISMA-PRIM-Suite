import { BROWSER_SEQUENCE_CASES } from './browser-sequences.mjs';

const PAGE_SIZE = 100;
const TRIAGE =
  /<!-- fuzz-triage: (nightly-fuzz|nightly-ui-chaos) (\d+) ([a-z0-9-]+) (product-defect|false-alert)(?: #(\d+))? -->/gu;
const UI_TRIAGE =
  /^<!-- triage-ui-chaos-(\d+)-([a-z0-9-]+) -->[\s\S]*\bis a test false alarm\b/iu;
const API_REPORT = '<!-- nightly-fuzz: failed -->';
const trusted = ({ author_association: role }) =>
  ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(role);
export const hasFailure = ({ conclusion }) =>
  ['failure', 'timed_out', 'startup_failure', 'action_required'].includes(
    conclusion,
  );
export const alertKey = (workflow, runId, target) =>
  [workflow, runId, target].join(':');

export async function readPages(get, path, key) {
  const result = [];
  for (let page = 1; ; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const response = await get(
      path + separator + 'per_page=' + PAGE_SIZE + '&page=' + page,
    );
    const batch = key === undefined ? response : response[key];
    if (!Array.isArray(batch)) throw new Error('Unexpected GitHub page.');
    result.push(...batch);
    if (batch.length < PAGE_SIZE) return result;
  }
}

const generatedJourneys = new Set(
  BROWSER_SEQUENCE_CASES.map(({ journey }) => journey),
);

function uiFailureSignature(entry, failure, runId) {
  const { journey, sequences } = entry;
  const { project, title, seed, error } = failure;
  if (!generatedJourneys.has(journey))
    return JSON.stringify([journey, project, title, seed, error]);
  const trials = (sequences ?? []).filter(
    (sequence) =>
      sequence.run === failure.run &&
      sequence.seed === seed &&
      sequence.status !== 'passed',
  );
  // A generated failure can inherit another run's verdict only for the same
  // counterexample. An interruption without a shrink path is local to its run.
  if (!trials.length || trials.some(({ path }) => path === null))
    return JSON.stringify([journey, runId, project, title, seed]);
  const replays = trials
    .map(({ caseId, width, steps, path }) =>
      JSON.stringify([caseId, width, steps, path]),
    )
    .sort();
  return JSON.stringify([journey, project, title, seed, replays]);
}

export async function readFuzzTriage(
  get,
  since,
  { inspection, inspectionComments, nightsInComment, currentNight },
) {
  const fuzzIssues = await readPages(
    get,
    'issues?labels=fuzz-found&state=all' +
      (since ? '&since=' + encodeURIComponent(since) : ''),
  );
  const issues = [inspection, ...fuzzIssues].filter(
    (issue) => issue && !issue.pull_request,
  );
  const dispositions = new Map();
  const repetitions = new Map();
  const repeat = (key, signature) => {
    if (!repetitions.has(key)) repetitions.set(key, new Set());
    repetitions.get(key).add(signature);
  };
  const record = (workflow, run, target, result, reference, evidence) => {
    const key = alertKey(workflow + '.yml', run, target);
    const prior = dispositions.get(key);
    if (prior && prior.result !== result) {
      dispositions.set(key, { result: 'untriaged', reference: key });
      return;
    }
    dispositions.set(key, { result, reference: reference ?? key, evidence });
  };
  for (const issue of issues) {
    const comments =
      issue === inspection && inspectionComments
        ? inspectionComments
        : await readPages(
            get,
            'issues/' +
              issue.number +
              '/comments' +
              (since ? '?since=' + encodeURIComponent(since) : ''),
          );
    const discussion = [issue, ...comments];
    for (const entry of discussion.filter(trusted)) {
      const evidence = entry.html_url;
      for (const [, workflow, run, target, result, reference] of (
        entry.body ?? ''
      ).matchAll(TRIAGE)) {
        record(workflow, run, target, result, reference, evidence);
      }
      if (issue === inspection) {
        const falseAlarm = UI_TRIAGE.exec(entry.body ?? '');
        if (falseAlarm) {
          const [, run, target] = falseAlarm;
          record(
            'nightly-ui-chaos',
            run,
            target,
            'false-alert',
            undefined,
            evidence,
          );
        }
      }
    }

    if (issue === inspection) {
      const nights = comments.flatMap(({ user, body }) => {
        if (user?.login !== 'github-actions[bot]') return [];
        const week =
          /^<!-- nightly-ui-chaos week=(\d{4}-\d{2}-\d{2}) -->/u.exec(
            body ?? '',
          )?.[1];
        return week ? (nightsInComment(body, week) ?? []) : [];
      });
      if (currentNight) nights.push(currentNight);
      for (const night of nights)
        for (const entry of night.journeys)
          for (const failure of entry.failures)
            repeat(
              alertKey('nightly-ui-chaos.yml', night.runId, entry.journey),
              uiFailureSignature(entry, failure, night.runId),
            );
      continue;
    }

    // Older API tracking issues kept the explicit triage in an owner reply.
    // Apply it to the reports only when all name the same file and invariant.
    const reports = discussion.filter(
      ({ user, body }) =>
        user?.login === 'github-actions[bot]' && body?.includes(API_REPORT),
    );
    const apiFalseAlarm = discussion
      .filter(trusted)
      .some(({ body }) =>
        /^Triage:[\s\S]*\bAPI correctly returns\b[\s\S]*\bfuzz command incorrectly requires\b/iu.test(
          body ?? '',
        ),
      );
    if (reports.length === 0) continue;
    const cases = reports.map(({ body }) => {
      const modules = [
        ...body.matchAll(/\*\*Fuzzed file:\*\* \x60src\/([^/]+)\//gu),
      ];
      const invariants = [
        ...body.matchAll(/\*\*Broken invariant:\*\* \x60([^\x60]+)\x60/gu),
      ];
      const run = /\/actions\/runs\/(\d+)/u.exec(body)?.[1];
      const seed = /\*\*Seed:\*\* \x60(\d+)\x60/u.exec(body)?.[1];
      const path = /FUZZ_PATH='([^']+)'/u.exec(body)?.[1];
      return modules.length === 1 && invariants.length === 1 && run
        ? {
            target: modules[0][1],
            invariant: invariants[0][1],
            run,
            seed,
            path,
          }
        : null;
    });
    for (const entry of cases) {
      if (!entry?.seed || !entry.path) continue;
      const { run, target, invariant, seed, path } = entry;
      repeat(
        alertKey('nightly-fuzz.yml', run, target),
        JSON.stringify([target, invariant, seed, path]),
      );
    }
    const first = cases[0];
    if (
      apiFalseAlarm &&
      first &&
      cases.every(
        (entry) =>
          entry?.target === first.target && entry.invariant === first.invariant,
      )
    ) {
      for (const { run, target } of cases)
        record('nightly-fuzz', run, target, 'false-alert', issue.number);
    }
  }
  return { dispositions, repetitions };
}

export function resolveFuzzAlerts(alerts, { dispositions, repetitions }) {
  const resolved = new Map();
  // The same exact replay can be recorded in different workflow runs. Its
  // triage carries across those reports only if their explicit answers agree.
  const known = new Map();
  const signatureOf = (key) => {
    const signatures = repetitions.get(key);
    return signatures?.size === 1 ? [...signatures][0] : null;
  };
  for (const key of alerts) {
    const signature = signatureOf(key);
    const disposition = dispositions.get(key);
    if (!signature || !disposition) continue;
    const prior = known.get(signature);
    const result =
      !prior || prior.result === disposition.result
        ? disposition.result
        : 'untriaged';
    known.set(signature, {
      result,
      evidence: (prior ?? disposition).evidence,
      reference:
        result === 'untriaged' ? signature : (prior ?? disposition).reference,
    });
  }
  for (const key of alerts) {
    const signature = signatureOf(key);
    const disposition = known.get(signature) ??
      dispositions.get(key) ?? {
        result: 'untriaged',
        reference: signature ?? key,
      };
    resolved.set(key, disposition);
  }
  return resolved;
}
