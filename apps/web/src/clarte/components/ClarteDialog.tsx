import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { useModalFocus } from './use-modal-focus';

/**
 * A centred form or confirmation. The owner keeps its draft and actions;
 * a footer submit button can point to the form with the HTML `form` attribute.
 */
export function ClarteDialog({
  title,
  description,
  role = 'dialog',
  children,
  actions,
  dismissible = true,
  initialFocus,
  onDismiss,
}: Readonly<{
  title: string;
  description?: string;
  role?: 'dialog' | 'alertdialog';
  children?: ReactNode;
  actions: ReactNode;
  dismissible?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  onDismiss: () => void;
}>) {
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const handleKeyDown = useModalFocus({
    container: dialog,
    initialFocus,
    onDismiss: () => {
      if (dismissible) onDismiss();
    },
  });
  return (
    <div className="clarte-layer clarte-layer--center">
      <div
        ref={dialog}
        className="clarte-dialog"
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <h2 id={titleId}>{title}</h2>
        {(description || children) && (
          <div className="clarte-dialog-body">
            {description && <p id={descriptionId}>{description}</p>}
            {children}
          </div>
        )}
        <footer className="clarte-dialog-actions">{actions}</footer>
      </div>
    </div>
  );
}
