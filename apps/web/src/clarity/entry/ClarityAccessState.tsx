import { useAppCopy } from '../../app.copy';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { ClarityPage } from './ClarityPage';

/** An access state shown before the frame, with the current interface's text. */
export type ClarityAccessStateKind =
  'checking' | 'inactive' | 'error' | 'signed-out';

/**
 * Access being verified, refused as inactive, unverifiable, or requiring a
 * sign-in. Each state keeps its current announcement: the check is a status,
 * the others are alerts. None of them offers an action the current interface
 * does not have.
 */
export function ClarityAccessState({
  state,
}: Readonly<{ state: ClarityAccessStateKind }>) {
  const copy = useAppCopy();
  return <ClarityPage>{accessState(state, copy)}</ClarityPage>;
}

function accessState(
  state: ClarityAccessStateKind,
  copy: ReturnType<typeof useAppCopy>,
) {
  switch (state) {
    case 'checking':
      return <ClarityLoadingState label={copy.checkingAccess} />;
    case 'inactive':
      return <ClarityErrorState title={copy.inactiveAccess} />;
    case 'error':
      return <ClarityErrorState title={copy.accessError} />;
    case 'signed-out':
      return (
        <div role="alert">
          <ClarityEmptyState title={copy.signInRequired} />
        </div>
      );
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}
