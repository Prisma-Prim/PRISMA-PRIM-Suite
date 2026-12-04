import { X } from 'lucide-react';
import { useId, useRef, type ReactNode, type Ref } from 'react';
import { useClarityComponentCopy } from './clarity-components.copy';
import { useModalFocus } from './use-modal-focus';

/**
 * A modal panel from the right edge for one record's details or a form. The
 * owner renders it while open and unmounts it on `onClose`; focus returns to
 * the element that opened it. While `dismissible` is false, for example
 * during a protected write, the panel stays open: Escape, the backdrop and
 * the close button do nothing. `titleRef` lets the owner move focus to the
 * title, which is then focusable. `icon` is a decorative mark beside it.
 * With `open`, the owner instead keeps the panel mounted while it is closed,
 * so the drafts, reads and commands of what it holds survive closing; a
 * closed panel is hidden and takes no focus.
 */
export function ClaritySidePanel({
  title,
  description,
  navigation,
  footer,
  dismissible = true,
  titleRef,
  icon,
  width = 'standard',
  open = true,
  onClose,
  children,
}: Readonly<{
  title: string;
  description?: string;
  navigation?: ReactNode;
  footer?: ReactNode;
  dismissible?: boolean;
  titleRef?: Ref<HTMLHeadingElement>;
  icon?: ReactNode;
  width?: 'standard' | 'wide';
  open?: boolean;
  onClose: () => void;
  children: ReactNode;
}>) {
  const copy = useClarityComponentCopy();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = () => {
    if (dismissible) onClose();
  };
  const handleKeyDown = useModalFocus({
    container: panel,
    onDismiss: close,
    active: open,
  });
  return (
    <div
      className="clarity-layer clarity-layer--side"
      hidden={!open}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={panel}
        className="clarity-side-panel"
        data-width={width === 'wide' ? width : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <header className="clarity-side-panel-head">
          {icon && (
            <span className="clarity-side-panel-icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <div>
            <h2
              id={titleId}
              ref={titleRef}
              tabIndex={titleRef ? -1 : undefined}
            >
              {title}
            </h2>
            {description && <p>{description}</p>}
          </div>
          <button
            type="button"
            className="clarity-icon-button"
            aria-label={copy.close}
            disabled={!dismissible}
            onClick={close}
          >
            <X aria-hidden="true" />
          </button>
        </header>
        {navigation}
        <div className="clarity-side-panel-body">{children}</div>
        {footer && (
          <footer className="clarity-side-panel-foot">{footer}</footer>
        )}
      </div>
    </div>
  );
}
