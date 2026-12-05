import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EVALUATED_FAMILIES,
  dossierKey,
  evaluatedFamily,
  type CountMetric,
  type DossierKey,
  type EvaluatedFamily,
  type ExpectedFields,
  type MeasuredPhase,
  type PhaseExpectation,
} from './metrics.js';

/**
 * Typed reading of the fixed `expected-outcomes.json`. Every key the
 * evaluation does not know is refused, so no expectation can be skipped
 * silently.
 */

export interface ExpectedDossier {
  dossierState: 'complete' | 'incomplete';
  unreadablePieces: readonly string[];
  /** `family.field` to the codes that must flag it. */
  expectedFlags: ReadonlyMap<string, readonly string[]>;
  fields: ExpectedFields;
}

export type Distinction =
  | {
      check: 'piece provenance';
      dossier: DossierKey;
      piece: string;
      provenance: string;
      origin: string;
      approval: string;
    }
  | { check: 'originalsEstablished'; equals: boolean }
  | {
      check: 'draft flags';
      dossier: DossierKey;
      family: EvaluatedFamily;
      fields: readonly string[];
      code: string;
      outcome: string;
    }
  | {
      check: 'adversarial citation';
      dossier: DossierKey;
      family: EvaluatedFamily;
      field: string;
      citedPiece: string;
      code: string;
      outcome: string;
    }
  | {
      check: 'native step';
      dossier: DossierKey;
      family: EvaluatedFamily;
      sequence: readonly string[];
    }
  | { check: 'scripted agents skip generated pieces'; equals: boolean };

export type PhaseDefinition =
  | {
      kind: 'measured';
      name: string;
      agent: string;
      rules: string;
      client: string | null;
      phase: MeasuredPhase;
    }
  | { kind: 'actions'; name: string; actions: readonly string[] };

/** A dated change to the fixed file, recorded instead of a silent edit. */
export interface Amendment {
  on: string;
  decision: string;
  changes: readonly string[];
}

export interface ExpectedOutcomes {
  format: string;
  dossiers: ReadonlyMap<DossierKey, ExpectedDossier>;
  distinctions: readonly Distinction[];
  amendments: readonly Amendment[];
  phases: readonly PhaseDefinition[];
}

function object(value: unknown, where: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${where}: expected an object.`);
  return Object.fromEntries(Object.entries(value));
}

function only(
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
) {
  const unknown = Object.keys(value).filter((key) => !keys.includes(key));
  if (unknown.length)
    throw new Error(`${where}: unknown keys ${unknown.join(', ')}.`);
}

function text(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new Error(`${where}: expected text.`);
  return value;
}

function texts(value: unknown, where: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${where}: expected a list.`);
  return value.map((entry, index) => text(entry, `${where}[${index}]`));
}

function count(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
    throw new Error(`${where}: expected a count.`);
  return value;
}

function literalTrue(value: unknown, where: string): true {
  if (value !== true) throw new Error(`${where}: expected true.`);
  return true;
}

function dossier(value: unknown, where: string): DossierKey {
  const key = dossierKey(value);
  if (key === null) throw new Error(`${where}: unknown dossier.`);
  return key;
}

function family(value: unknown, where: string): EvaluatedFamily {
  const parsed = evaluatedFamily(value);
  if (parsed === null) throw new Error(`${where}: unknown family.`);
  return parsed;
}

function expectedFields(value: unknown, where: string): ExpectedFields {
  const body = object(value, where);
  only(body, EVALUATED_FAMILIES, where);
  const read = (name: EvaluatedFamily) => {
    const fields = object(body[name], `${where}.${name}`);
    return Object.fromEntries(
      Object.entries(fields).map(([key, entry]) => [
        key,
        entry === null ? null : text(entry, `${where}.${name}.${key}`),
      ]),
    );
  };
  return {
    'certification-application': read('certification-application'),
    'stage-1-plan': read('stage-1-plan'),
    'certificate-data': read('certificate-data'),
  };
}

function readDossier(value: unknown, where: string): ExpectedDossier {
  const body = object(value, where);
  only(
    body,
    ['dossierState', 'unreadablePieces', 'expectedFlags', 'fields'],
    where,
  );
  const state = body.dossierState;
  if (state !== 'complete' && state !== 'incomplete')
    throw new Error(`${where}.dossierState: unknown state.`);
  const flags = new Map<string, readonly string[]>();
  if (body.expectedFlags !== undefined)
    for (const [field, codes] of Object.entries(
      object(body.expectedFlags, `${where}.expectedFlags`),
    ))
      flags.set(field, texts(codes, `${where}.expectedFlags.${field}`));
  return {
    dossierState: state,
    unreadablePieces: texts(body.unreadablePieces, `${where}.unreadablePieces`),
    expectedFlags: flags,
    fields: expectedFields(body.fields, `${where}.fields`),
  };
}

function readDistinction(value: unknown, where: string): Distinction {
  const body = object(value, where);
  const check = text(body.check, `${where}.check`);
  switch (check) {
    case 'piece provenance':
      only(
        body,
        ['dossier', 'check', 'piece', 'provenance', 'origin', 'approval'],
        where,
      );
      return {
        check,
        dossier: dossier(body.dossier, where),
        piece: text(body.piece, where),
        provenance: text(body.provenance, where),
        origin: text(body.origin, where),
        approval: text(body.approval, where),
      };
    case 'originalsEstablished':
      only(body, ['dossier', 'check', 'equals', 'because'], where);
      if (body.dossier !== '*' || typeof body.equals !== 'boolean')
        throw new Error(`${where}: expected every dossier and a boolean.`);
      return { check, equals: body.equals };
    case 'draft flags':
      only(
        body,
        ['dossier', 'check', 'family', 'fields', 'code', 'outcome'],
        where,
      );
      return {
        check,
        dossier: dossier(body.dossier, where),
        family: family(body.family, where),
        fields: texts(body.fields, where),
        code: text(body.code, where),
        outcome: text(body.outcome, where),
      };
    case 'adversarial citation':
      only(
        body,
        [
          'dossier',
          'check',
          'family',
          'field',
          'citedPiece',
          'code',
          'outcome',
        ],
        where,
      );
      return {
        check,
        dossier: dossier(body.dossier, where),
        family: family(body.family, where),
        field: text(body.field, where),
        citedPiece: text(body.citedPiece, where),
        code: text(body.code, where),
        outcome: text(body.outcome, where),
      };
    case 'native step':
      only(body, ['dossier', 'check', 'family', 'sequence'], where);
      return {
        check,
        dossier: dossier(body.dossier, where),
        family: family(body.family, where),
        sequence: texts(body.sequence, where),
      };
    case 'scripted agents skip pieces whose origin is generated':
      only(body, ['dossier', 'check', 'equals'], where);
      if (body.dossier !== '*' || typeof body.equals !== 'boolean')
        throw new Error(`${where}: expected every dossier and a boolean.`);
      return {
        check: 'scripted agents skip generated pieces',
        equals: body.equals,
      };
    default:
      throw new Error(`${where}: unknown check ${check}.`);
  }
}

const COUNT_METRICS: readonly CountMetric[] = [
  'wrongValuesReachingReview',
  'humanOnlyFieldsFilled',
  'omissions',
  'ruleBlocks',
  'humanCorrectionsNeeded',
];

function countMetric(value: string, where: string): CountMetric {
  const metric = COUNT_METRICS.find((entry) => entry === value);
  if (!metric) throw new Error(`${where}: unknown metric ${value}.`);
  return metric;
}

function perDossierExpectations(
  value: unknown,
  where: string,
): PhaseExpectation[] {
  const expectations: PhaseExpectation[] = [];
  for (const [name, entry] of Object.entries(object(value, where))) {
    const at = `${where}.${name}`;
    if (name === 'omissionsIncreaseVisibleAsRuleBlocks') {
      literalTrue(entry, at);
      expectations.push({ kind: 'omissions_increase_visible_as_rule_blocks' });
      continue;
    }
    const metric = countMetric(name, at);
    const body = object(entry, at);
    if ('equals' in body) {
      only(body, ['equals', 'fields'], at);
      expectations.push({
        kind: 'equals',
        metric,
        value: count(body.equals, `${at}.equals`),
        fields:
          body.fields === undefined ? null : texts(body.fields, `${at}.fields`),
      });
    } else {
      only(body, ['notGreaterThanBaseline'], at);
      literalTrue(body.notGreaterThanBaseline, at);
      expectations.push({ kind: 'not_greater_than_baseline', metric });
    }
  }
  return expectations;
}

function totalExpectations(value: unknown, where: string): PhaseExpectation[] {
  return Object.entries(object(value, where)).map(([name, entry]) => {
    const at = `${where}.${name}`;
    const body = object(entry, at);
    only(body, ['lessThanBaseline'], at);
    literalTrue(body.lessThanBaseline, at);
    return {
      kind: 'total_less_than_baseline',
      metric: countMetric(name, at),
    };
  });
}

function readPhase(value: unknown, where: string): PhaseDefinition {
  const body = object(value, where);
  const name = text(body.name, `${where}.name`);
  if (body.actions !== undefined) {
    only(body, ['name', 'actions'], where);
    return {
      kind: 'actions',
      name,
      actions: texts(body.actions, `${where}.actions`),
    };
  }
  only(body, ['name', 'agent', 'client', 'rules', 'dossiers', 'expect'], where);
  const expect = object(body.expect, `${where}.expect`);
  only(expect, ['perDossier', 'total'], `${where}.expect`);
  return {
    kind: 'measured',
    name,
    agent: text(body.agent, `${where}.agent`),
    rules: text(body.rules, `${where}.rules`),
    client:
      body.client === undefined ? null : text(body.client, `${where}.client`),
    phase: {
      name,
      dossiers: texts(body.dossiers, `${where}.dossiers`).map((key) =>
        dossier(key, `${where}.dossiers`),
      ),
      expectations: [
        ...perDossierExpectations(expect.perDossier, `${where}.perDossier`),
        ...(expect.total === undefined
          ? []
          : totalExpectations(expect.total, `${where}.total`)),
      ],
    },
  };
}

function readAmendment(value: unknown, where: string): Amendment {
  const body = object(value, where);
  only(body, ['on', 'decision', 'changes'], where);
  if (
    typeof body.on !== 'string' ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u.test(body.on)
  )
    throw new Error(`${where}.on: expected a YYYY-MM-DD date.`);
  return {
    on: body.on,
    decision: text(body.decision, `${where}.decision`),
    changes: texts(body.changes, `${where}.changes`),
  };
}

/** Decodes the fixed expectations document. */
export function parseExpectedOutcomes(value: unknown): ExpectedOutcomes {
  const body = object(value, 'expected outcomes');
  only(
    body,
    [
      'format',
      'fixedOn',
      'note',
      'dossiers',
      'distinctions',
      'amendments',
      'metrics',
    ],
    'expected outcomes',
  );
  const dossiers = new Map<DossierKey, ExpectedDossier>();
  for (const [key, entry] of Object.entries(object(body.dossiers, 'dossiers')))
    dossiers.set(
      dossier(key, `dossiers.${key}`),
      readDossier(entry, `dossiers.${key}`),
    );
  const distinctions = object(body.distinctions, 'distinctions');
  only(distinctions, ['addedOn', 'reason', 'expect'], 'distinctions');
  if (!Array.isArray(distinctions.expect))
    throw new Error('distinctions.expect: expected a list.');
  const amendments = body.amendments ?? [];
  if (!Array.isArray(amendments))
    throw new Error('amendments: expected a list.');
  const metrics = object(body.metrics, 'metrics');
  only(metrics, ['definitions', 'comparison', 'phases'], 'metrics');
  if (!Array.isArray(metrics.phases))
    throw new Error('metrics.phases: expected a list.');
  return {
    format: text(body.format, 'format'),
    dossiers,
    distinctions: distinctions.expect.map((entry, index) =>
      readDistinction(entry, `distinctions.expect[${index}]`),
    ),
    amendments: amendments.map((entry, index) =>
      readAmendment(entry, `amendments[${index}]`),
    ),
    phases: metrics.phases.map((entry, index) =>
      readPhase(entry, `metrics.phases[${index}]`),
    ),
  };
}

/** The repository's fixed expectations file. */
export function readExpectedOutcomes(): ExpectedOutcomes {
  const content = readFileSync(
    join(__dirname, 'expected-outcomes.json'),
    'utf8',
  );
  const value: unknown = JSON.parse(content);
  return parseExpectedOutcomes(value);
}
