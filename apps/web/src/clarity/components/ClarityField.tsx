import { useId, type ReactNode } from 'react';

/** The attributes a field gives its control, for inputs and the shared Select. */
export type ClarityFieldControl = Readonly<{
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}>;

/**
 * A labelled Clarity field. It renders the label, hint and error and hands the
 * control the id and descriptions that tie them together; the control keeps
 * its own value and events. For the shared Select pass `id`, and pass
 * `aria-describedby` as `describedBy` and `aria-invalid` as `invalid`.
 */
export function ClarityField({
  label,
  labelHidden = false,
  hint,
  error,
  announceError = false,
  children,
}: Readonly<{
  label: string;
  /** A search field whose purpose its icon and placeholder show keeps its label for assistive technology only. */
  labelHidden?: boolean;
  hint?: string;
  error?: string;
  /** Announce new errors when the form has no other alert for this field. */
  announceError?: boolean;
  children: (control: ClarityFieldControl) => ReactNode;
}>) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="clarity-field" data-invalid={error ? true : undefined}>
      <label
        htmlFor={id}
        className={labelHidden ? 'clarity-visually-hidden' : undefined}
      >
        {label}
      </label>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
      })}
      {hint && (
        <p id={hintId} className="clarity-field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          className="clarity-field-error"
          role={announceError ? 'alert' : undefined}
        >
          {error}
        </p>
      )}
    </div>
  );
}
