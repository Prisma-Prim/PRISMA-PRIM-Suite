import { useState, type RefObject } from 'react';

type PanelSection<Id extends string> = Readonly<{
  id: Id;
  label: string;
  target: RefObject<HTMLElement | null>;
  disabled?: boolean;
  /** Runs before a `scroll` reveal, for a section that changes what its target shows. */
  onSelect?: () => void;
}>;

/**
 * Section shortcuts leave the screen URL and the panel's contents in place.
 * The underline always marks the last one used. Only an owner whose content
 * follows the choice passes `selection`, which exposes it as pressed.
 * `focus` also moves focus to the target, and an absent target changes
 * nothing; `scroll` only brings the target into view.
 */
export function ClarityPanelSections<Id extends string>({
  label,
  sections,
  selection,
  reveal = 'focus',
}: Readonly<{
  label: string;
  sections: readonly PanelSection<Id>[];
  selection?: Readonly<{ current: Id; select: (id: Id) => void }>;
  reveal?: 'focus' | 'scroll';
}>) {
  const [selected, setSelected] = useState<Id>();
  const active = selection?.current ?? selected ?? sections[0]?.id;
  const select = selection?.select ?? setSelected;
  return (
    <nav className="clarity-panel-sections" aria-label={label}>
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          disabled={section.disabled}
          aria-pressed={selection ? section.id === active : undefined}
          data-active={section.id === active || undefined}
          onClick={() => {
            if (reveal === 'scroll') {
              select(section.id);
              section.onSelect?.();
              requestAnimationFrame(() =>
                section.target.current?.scrollIntoView?.({ block: 'start' }),
              );
              return;
            }
            const target = section.target.current;
            if (!target) return;
            select(section.id);
            target.scrollIntoView?.({ block: 'start' });
            target.focus({ preventScroll: true });
          }}
        >
          {section.label}
        </button>
      ))}
    </nav>
  );
}
