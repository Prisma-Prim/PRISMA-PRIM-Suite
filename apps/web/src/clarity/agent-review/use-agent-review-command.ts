import { useState } from 'react';
import type { ApiResult } from '../../api/authenticated-api-client';
import { useScopedOperation } from '../../api/use-scoped-operation';
import type { AgentReviewTransport } from './use-agent-review-transport';

/** One idempotent write as sent: a retry repeats it exactly, key included. */
export type AgentReviewWrite = Readonly<{
  path: string;
  body: string;
  key: string;
}>;

/**
 * Where a write stands: idle, sending, settled with the screen's own outcome,
 * or uncertain when no answer said whether it was recorded.
 */
export type CommandFeedback<C, O> =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'sending'; command: C }>
  | Readonly<{ status: 'uncertain'; command: C }>
  | O;

const IDLE = { status: 'idle' } as const;

/**
 * The writes of one agent review screen, one at a time under `operation`:
 * a newer write or a changed access scope retires the previous one, whose
 * answer is then ignored. A transport failure or an unanswered write is
 * uncertain and keeps its command for an exact retry; any other answer is
 * read by `settle`, which may itself find it uncertain, and then reported to
 * `onSettled` with the raw result. An answer `settle` throws on is uncertain
 * and reported to nobody.
 */
export function useAgentReviewCommand<C extends AgentReviewWrite, O>({
  transport,
  operation,
  settle,
  onSending,
  onSettled,
}: Readonly<{
  transport: AgentReviewTransport;
  operation: string;
  settle: (command: C, result: ApiResult<unknown>) => O | 'uncertain';
  onSending?: (command: C) => void;
  onSettled?: (
    command: C,
    result: ApiResult<unknown>,
    feedback: CommandFeedback<C, O>,
  ) => void;
}>) {
  const writes = useScopedOperation(operation);
  const [feedback, setFeedback] = useState<CommandFeedback<C, O>>(IDLE);

  async function send(command: C) {
    const signal = writes.begin();
    if (!signal) return;
    onSending?.(command);
    setFeedback({ status: 'sending', command });
    let result: ApiResult<unknown>;
    try {
      result = await transport.write(signal, command.path, command);
    } catch {
      if (!signal.aborted) setFeedback({ status: 'uncertain', command });
      return;
    }
    if (signal.aborted) return;
    let outcome: O | 'uncertain';
    try {
      outcome =
        result.status === 'error' ? 'uncertain' : settle(command, result);
    } catch {
      // An answer the screen cannot read leaves the write uncertain.
      setFeedback({ status: 'uncertain', command });
      return;
    }
    const next: CommandFeedback<C, O> =
      outcome === 'uncertain' ? { status: 'uncertain', command } : outcome;
    setFeedback(next);
    onSettled?.(command, result, next);
  }

  return {
    feedback,
    send,
    reset: () => setFeedback(IDLE),
  };
}
