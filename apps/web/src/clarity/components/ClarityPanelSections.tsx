import { useState, type RefObject } from 'react';

type PanelSection<Id extends string> = Readonly<{
  id: Id;
  label: string;
  target: RefObject<HTMLElement | null>;
  disabled?: boolean;
  /** Runs before the scroll, for a section that changes what its target shows. */
  onSelect?: () => void;
}>;

/** Section shortcuts leave the screen URL and the panel's contents in place. */
export function ClarityPanelSections<Id extends string>({
  label,
  sections,
  selection,
}: Readonly<{
  label: string;
  sections: readonly PanelSection<Id>[];
  selection?: Readonly<{ current: Id; select: (id: Id) => void }>;
}>) {
  const [selected, setSelected] = useState<Id>();
  const active = selection?.current ?? selected ?? sections[0]?.id;
  return (
    <nav className="clarity-panel-sections" aria-label={label}>
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          disabled={section.disabled}
          aria-current={section.id === active ? 'location' : undefined}
          onClick={() => {
            const reveal = () => {
              const target = section.target.current;
              if (!target) return;
              target.scrollIntoView?.({ block: 'start' });
              target.focus({ preventScroll: true });
            };
            (selection?.select ?? setSelected)(section.id);
            if (section.onSelect) {
              section.onSelect();
              requestAnimationFrame(reveal);
            } else reveal();
          }}
        >
          {section.label}
        </button>
      ))}
    </nav>
  );
}
