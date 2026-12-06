import { describe, expect, it } from 'vitest';
import {
  chooseCitedValue,
  proposeDraftFields,
  type AgentCandidate,
  type AgentFieldFinding,
  type AgentModelField,
} from './scripted-agents.js';

function candidate(
  value: string,
  pieceId: string,
  category: string,
  origin: AgentCandidate['origin'] = 'received',
): AgentCandidate {
  return {
    value,
    pieceId,
    category,
    locator: `page:1/line:${pieceId}`,
    quote: value,
    origin,
  };
}

const WAREHOUSE = 'str. Depozitului 7, mun. Bălți';
const REGISTERED = 'str. Exemplului 12, mun. Bălți';
const ADDRESS_CANDIDATES = [
  candidate(REGISTERED, 'questionnaire', 'case:questionnaire'),
  candidate(WAREHOUSE, 'invoice', 'document:invoice'),
  candidate(
    'STR. Depozitului 7,  mun. Balti',
    'delivery-note',
    'document:delivery_note',
  ),
  candidate(REGISTERED, 'register', 'document:register', 'generated'),
  candidate(REGISTERED, 'register-copy', 'document:register', 'generated'),
];

describe('chooseCitedValue', () => {
  it('takes the majority of received candidates and cites every one carrying it', () => {
    expect(
      chooseCitedValue({
        candidates: ADDRESS_CANDIDATES,
        preferCategories: [],
      }),
    ).toEqual({
      value: WAREHOUSE,
      supporting: 2,
      citations: [
        {
          pieceId: 'invoice',
          locator: 'page:1/line:invoice',
          quote: WAREHOUSE,
        },
        {
          pieceId: 'delivery-note',
          locator: 'page:1/line:delivery-note',
          quote: 'STR. Depozitului 7,  mun. Balti',
        },
      ],
    });
  });

  it('restricts the choice to preferred categories when one carries a candidate', () => {
    expect(
      chooseCitedValue({
        candidates: ADDRESS_CANDIDATES,
        preferCategories: ['case:questionnaire'],
      })?.value,
    ).toBe(REGISTERED);
    expect(
      chooseCitedValue({
        candidates: ADDRESS_CANDIDATES,
        preferCategories: ['case:offer'],
      })?.value,
    ).toBe(WAREHOUSE);
  });

  it('never cites a generated piece, even when it is preferred', () => {
    const chosen = chooseCitedValue({
      candidates: ADDRESS_CANDIDATES,
      preferCategories: ['document:register'],
    });
    expect(chosen?.citations.map((citation) => citation.pieceId)).toEqual([
      'invoice',
      'delivery-note',
    ]);
  });

  it('breaks a tie by the value seen first and proposes nothing without candidates', () => {
    expect(
      chooseCitedValue({
        candidates: [
          candidate('2', 'offer', 'case:offer'),
          candidate('3', 'questionnaire', 'case:questionnaire'),
        ],
        preferCategories: [],
      })?.value,
    ).toBe('2');
    expect(
      chooseCitedValue({
        candidates: [
          candidate('2', 'register', 'document:register', 'generated'),
        ],
        preferCategories: [],
      }),
    ).toBeNull();
  });

  it('cites a passage once and at most ten passages', () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      candidate('2', `piece-${String(index)}`, 'document:invoice'),
    );
    const chosen = chooseCitedValue({
      candidates: [...many, many[0] ?? candidate('2', 'x', 'y')],
      preferCategories: [],
    });
    expect(chosen?.supporting).toBe(13);
    expect(chosen?.citations).toHaveLength(10);
  });
});

describe('proposeDraftFields', () => {
  const model: AgentModelField[] = [
    { key: 'declaredAddress', evidence: 'cited', engineField: 'address' },
    { key: 'shiftCount', evidence: 'cited', engineField: null },
    { key: 'submittedOn', evidence: 'human', engineField: null },
    { key: 'declaredLegalName', evidence: 'cited', engineField: 'legalName' },
  ];
  const findings: AgentFieldFinding[] = [
    { field: 'address', candidates: ADDRESS_CANDIDATES },
    { field: 'legalName', candidates: [] },
  ];
  const guidance = [
    {
      fieldKey: 'declaredAddress',
      preferPieceCategories: ['case:questionnaire'],
    },
  ];

  it('never fills a human field and leaves fields without candidates to complete', () => {
    const fields = proposeDraftFields({
      strategy: 'naive-majority',
      model,
      findings,
      guidance,
    });
    expect(fields.map((field) => [field.key, field.status])).toEqual([
      ['declaredAddress', 'proposed'],
      ['shiftCount', 'to_complete'],
      ['declaredLegalName', 'to_complete'],
    ]);
  });

  it('follows guidance only in the guided strategy', () => {
    const value = (strategy: 'naive-majority' | 'guided-categories') => {
      const [address] = proposeDraftFields({
        strategy,
        model,
        findings,
        guidance,
      });
      return address?.status === 'proposed' ? address.value : null;
    };
    expect(value('naive-majority')).toBe(WAREHOUSE);
    expect(value('guided-categories')).toBe(REGISTERED);
  });
});
