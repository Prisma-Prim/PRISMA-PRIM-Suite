import { DEFAULT_REQUEST_TIMEOUT_MSEC } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { describe, expect, it } from 'vitest';
import { DOCUMENT_TEXT_MAX_TIMEOUT_MS } from '../document-text-extraction/index.js';
import {
  AGENT_REST_DEADLINE_MS,
  COMMON_CLIENT_TOOL_TIMEOUT_MS,
  MCP_RESULT_ALLOWANCE_MS,
  PIECE_TIME_LIMIT_ATTEMPTS,
  PIECE_TIME_LIMIT_MS,
  READING_LEASE_MS,
  READING_STEP_BUDGET_MS,
  STEP_OPENING_LOCK_WAIT_MS,
  STEP_TRANSACTION_ALLOWANCE_MS,
} from './reading-time-bounds.js';

describe('the chain of reading time bounds', () => {
  it('lets the extraction module honour the piece time limit', () => {
    expect(PIECE_TIME_LIMIT_MS).toBeLessThanOrEqual(
      DOCUMENT_TEXT_MAX_TIMEOUT_MS,
    );
  });

  it('fits a whole piece inside a step budget, so every step starts one', () => {
    expect(PIECE_TIME_LIMIT_MS).toBeLessThan(READING_STEP_BUDGET_MS);
  });

  it('finishes a step, with its transactions, before the MCP server stops waiting', () => {
    expect(STEP_OPENING_LOCK_WAIT_MS).toBeLessThan(
      STEP_TRANSACTION_ALLOWANCE_MS,
    );
    expect(
      READING_STEP_BUDGET_MS + STEP_TRANSACTION_ALLOWANCE_MS,
    ).toBeLessThanOrEqual(AGENT_REST_DEADLINE_MS);
  });

  it('answers the client before its own tool-call timeout', () => {
    expect(
      AGENT_REST_DEADLINE_MS + MCP_RESULT_ALLOWANCE_MS,
    ).toBeLessThanOrEqual(COMMON_CLIENT_TOOL_TIMEOUT_MS);
    // The installed MCP SDK's default request timeout is that common timeout.
    expect(COMMON_CLIENT_TOOL_TIMEOUT_MS).toBeLessThanOrEqual(
      DEFAULT_REQUEST_TIMEOUT_MSEC,
    );
  });

  it('keeps a lease through a waited step and frees it within one retry wait', () => {
    expect(READING_LEASE_MS).toBeGreaterThan(AGENT_REST_DEADLINE_MS);
    expect(READING_LEASE_MS).toBeGreaterThan(
      READING_STEP_BUDGET_MS + STEP_TRANSACTION_ALLOWANCE_MS,
    );
    expect(READING_LEASE_MS).toBeLessThanOrEqual(COMMON_CLIENT_TOOL_TIMEOUT_MS);
  });

  it('retries a time-limited piece a bounded number of times', () => {
    expect(PIECE_TIME_LIMIT_ATTEMPTS).toBeGreaterThanOrEqual(1);
    expect(PIECE_TIME_LIMIT_ATTEMPTS).toBeLessThanOrEqual(3);
  });
});
