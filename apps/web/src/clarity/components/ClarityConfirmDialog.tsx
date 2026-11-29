import { useRef } from 'react';
import { ClarityButton } from './ClarityButton';
import { ClarityDialog } from './ClarityDialog';
import { useClarityComponentCopy } from './clarity-components.copy';

/**
 * Asks before a consequential action. Focus starts on Cancel, Escape cancels,
 * and the confirm button states the action itself, never a bare "OK".
 */
export function ClarityConfirmDialog({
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
  const copy = useClarityComponentCopy();
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <ClarityDialog
      role="alertdialog"
      title={title}
      description={description}
      initialFocus={cancel}
      onDismiss={onCancel}
      actions={
        <>
          <ClarityButton ref={cancel} onClick={onCancel}>
            {cancelLabel ?? copy.cancel}
          </ClarityButton>
          <ClarityButton
            variant={tone}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={onConfirm}
          >
            {confirmLabel}
          </ClarityButton>
        </>
      }
    />
  );
}
