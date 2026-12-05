import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AUDIT_AGENT_TOOLS } from '../audit-agent-mcp/protocol.js';
import { dossierCursor, encodeDossierCursor } from './audit-agent-pages.js';

/**
 * A dossier page's cursor names the filter and the last dossier shown. The
 * native Case command allows an order reference of 64 UTF-16 code units in
 * any script, and the list a filter of 200: every such cursor stays one that
 * the REST reader and the MCP reader both accept.
 */

const CASE_ID = 'ffffffff-ffff-4fff-bfff-ffffffffffff';

/** References at the native bound whose cursor encoding is the longest. */
const LONGEST_REFERENCES = {
  cjk: '界'.repeat(64),
  // JSON spells each control character in six bytes.
  control: '\u0001'.repeat(64),
  quoted: '"\\'.repeat(32),
  astral: '😀'.repeat(32),
  mixed: '界\u0001"😀'.repeat(12) + '界'.repeat(4),
} as const;

const FILTERS = ['', '\u0001'.repeat(200), '界'.repeat(200)] as const;

function plain(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

/** The cursor argument the MCP server's list_audit_dossiers accepts. */
function mcpCursorSchema() {
  const tool = AUDIT_AGENT_TOOLS.find(
    (entry) => entry.definition.name === 'list_audit_dossiers',
  );
  const schema = plain(
    plain(plain(tool?.definition.inputSchema).properties).cursor,
  );
  const { maxLength, pattern } = schema;
  if (typeof maxLength !== 'number' || typeof pattern !== 'string')
    throw new Error('Expected a bounded MCP cursor.');
  return { maxLength, pattern: new RegExp(pattern, 'u') };
}

describe('dossier page cursors', () => {
  it('fit both readers for any order reference the native command allows', () => {
    const mcp = mcpCursorSchema();
    for (const [script, orderReference] of Object.entries(LONGEST_REFERENCES))
      for (const filter of FILTERS) {
        expect(orderReference.length, script).toBe(64);
        const cursor = encodeDossierCursor({
          orderReferencePrefix: filter,
          orderReference,
          caseId: CASE_ID,
        });
        expect(cursor.length, script).toBeLessThanOrEqual(mcp.maxLength);
        expect(cursor, script).toMatch(mcp.pattern);
        expect(dossierCursor(cursor, filter), script).toEqual({
          orderReference,
          caseId: CASE_ID,
        });
      }
  });

  it('continues only the filter it was made for', () => {
    const cursor = encodeDossierCursor({
      orderReferencePrefix: '界'.repeat(63),
      orderReference: `${'界'.repeat(63)}A`,
      caseId: CASE_ID,
    });
    for (const filter of ['', '界'.repeat(62), '界'.repeat(64)])
      expect(refusal(() => dossierCursor(cursor, filter))).toMatchObject({
        code: 'invalid_cursor',
      });
  });

  it('refuses a position no dossier page made, before it reaches a query', () => {
    const genuine = encodeDossierCursor({
      orderReferencePrefix: '',
      orderReference: 'CERT-001',
      caseId: CASE_ID,
    });
    const position: unknown = JSON.parse(
      Buffer.from(genuine, 'base64url').toString('utf8'),
    );
    if (!Array.isArray(position)) throw new Error('Expected a position.');
    const replaced = (part: number, value: unknown) =>
      Buffer.from(
        JSON.stringify(
          position.map((entry, at) => (at === part ? value : entry)),
        ),
        'utf8',
      ).toString('base64url');
    const reference = (bytes: Buffer) => bytes.toString('base64url');
    for (const cursor of [
      replaced(2, 'a'.repeat(36)),
      replaced(2, '-'.repeat(36)),
      replaced(2, CASE_ID.toUpperCase()),
      replaced(2, 7),
      replaced(1, reference(Buffer.from('CERT-\u0000', 'utf8'))),
      replaced(1, reference(Buffer.from([0x43, 0xff]))),
      replaced(1, ''),
      replaced(1, 'QR'),
      replaced(1, 'not base64!'),
      replaced(1, reference(Buffer.from('界'.repeat(65), 'utf8'))),
    ])
      expect(refusal(() => dossierCursor(cursor, ''))).toMatchObject({
        code: 'invalid_cursor',
      });
  });
});

/** The body of the HTTP refusal a call throws. */
function refusal(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    if (error instanceof HttpException) return error.getResponse();
    throw error;
  }
  throw new Error('Expected a refusal.');
}
