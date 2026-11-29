import { CircleAlert, CircleCheck } from 'lucide-react';
import type { ChatGptCallbackDelivery } from '../../dossier-analysis/ChatGptCallback';
import { useHarnessCopy } from '../../dossier-analysis/harness-copy';
import { useClarityEntryCopy } from './clarity-entry.copy';
import { ClarityPage } from './ClarityPage';

const deliveryTone = {
  waiting: 'neutral',
  received: 'success',
  failed: 'danger',
} as const satisfies Record<ChatGptCallbackDelivery, string>;

/**
 * The small window the ChatGPT consent returns to. The owner hands the code to
 * the window that opened it; this screen only says how that delivery stands.
 */
export function ClarityChatGptCallback({
  delivery,
}: Readonly<{ delivery: ChatGptCallbackDelivery }>) {
  const copy = useHarnessCopy();
  const entryCopy = useClarityEntryCopy();
  const message = {
    waiting: copy.callbackWaiting,
    received: copy.callback,
    failed: copy.callbackError,
  } satisfies Record<ChatGptCallbackDelivery, string>;
  return (
    <ClarityPage>
      <h1>{entryCopy.chatGptConnection}</h1>
      <p
        className={`clarity-page-callout clarity-page-callout--${deliveryTone[delivery]}`}
        role="status"
      >
        {delivery === 'waiting' ? (
          <span className="clarity-spinner" aria-hidden="true" />
        ) : delivery === 'received' ? (
          <CircleCheck aria-hidden="true" />
        ) : (
          <CircleAlert aria-hidden="true" />
        )}
        {message[delivery]}
      </p>
    </ClarityPage>
  );
}
