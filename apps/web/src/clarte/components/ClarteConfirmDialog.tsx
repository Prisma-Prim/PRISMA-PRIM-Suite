import { useRef } from 'react';
import { ClarteButton } from './ClarteButton';
import { ClarteDialog } from './ClarteDialog';
import { useClarteComponentCopy } from './clarte-components.copy';

/**
 * Asks before a consequential action. Focus starts on Cancel, Escape cancels,
 * and the confirm button states the action itself, never a bare "OK".
 */
export function ClarteConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: Readonly<{
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}>) {
  const copy = useClarteComponentCopy();
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <ClarteDialog
      role="alertdialog"
      title={title}
      description={description}
      initialFocus={cancel}
      onDismiss={onCancel}
      actions={
        <>
          <ClarteButton ref={cancel} onClick={onCancel}>
            {cancelLabel ?? copy.cancel}
          </ClarteButton>
          <ClarteButton
            variant={tone}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={onConfirm}
          >
            {confirmLabel}
          </ClarteButton>
        </>
      }
    />
  );
}
