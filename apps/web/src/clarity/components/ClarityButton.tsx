import type { ComponentProps } from 'react';

export type ClarityButtonVariant =
  'primary' | 'soft' | 'secondary' | 'quiet' | 'danger';

/**
 * A Clarity button. `primary` carries the one accent colour and is kept for
 * the main action of a screen or dialog.
 */
export function ClarityButton({
  variant = 'secondary',
  size = 'regular',
  className,
  type = 'button',
  ...props
}: ComponentProps<'button'> &
  Readonly<{
    variant?: ClarityButtonVariant;
    size?: 'regular' | 'small';
  }>) {
  return (
    <button
      type={type}
      className={[
        'clarity-button',
        `clarity-button--${variant}`,
        size === 'small' ? 'clarity-button--small' : undefined,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
}
