import { CornerDownLeft, Search } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { ClarityDestinationId } from './clarity-entries';

/** One authorized destination the jump list can open; never record data. */
export type ClarityJumpDestination = Readonly<{
  id: ClarityDestinationId;
  label: string;
  entryLabel: string;
}>;

type ClarityJumpListProps = Readonly<{
  destinations: readonly ClarityJumpDestination[];
  onChoose: (destination: ClarityDestinationId) => void;
  onDismiss: () => void;
  copy: Readonly<{
    title: string;
    placeholder: string;
    inputLabel: string;
    empty: string;
    hint: string;
  }>;
}>;

function searchable(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();
}

/** Destinations whose entry and tab labels contain every typed word. */
function matchingDestinations(
  destinations: readonly ClarityJumpDestination[],
  query: string,
): ClarityJumpDestination[] {
  const words = searchable(query).split(/\s+/u).filter(Boolean);
  return destinations.filter((destination) => {
    const text = searchable(`${destination.entryLabel} ${destination.label}`);
    return words.every((word) => text.includes(word));
  });
}

/**
 * The Ctrl K / Cmd K jump list: a modal combobox over the authorized
 * destinations the frame passes in. It searches labels only.
 */
export function ClarityJumpList({
  destinations,
  onChoose,
  onDismiss,
  copy,
}: ClarityJumpListProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const ids = useId();
  const matches = matchingDestinations(destinations, query);
  const activeIndex = Math.min(active, matches.length - 1);
  const activeMatch = matches[activeIndex];

  useEffect(() => {
    input.current?.focus();
  }, []);

  // Focus stays in the field, so the active option is brought into view here.
  const activeOptionId = activeMatch ? `${ids}-${activeMatch.id}` : undefined;
  useEffect(() => {
    if (activeOptionId)
      document
        .getElementById(activeOptionId)
        ?.scrollIntoView?.({ block: 'nearest' });
  }, [activeOptionId]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (matches.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((activeIndex + step + matches.length) % matches.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeMatch) onChoose(activeMatch.id);
    } else if (event.key === 'Tab') {
      // The field is the dialog's only focus stop; options follow the arrows.
      event.preventDefault();
    }
  }

  return (
    <div
      className="clarity-jump-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <div
        className="clarity-jump"
        role="dialog"
        aria-modal="true"
        aria-label={copy.title}
      >
        <div className="clarity-jump-field">
          <Search aria-hidden="true" />
          <label className="clarity-visually-hidden" htmlFor={`${ids}-input`}>
            {copy.inputLabel}
          </label>
          <input
            ref={input}
            id={`${ids}-input`}
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            placeholder={copy.placeholder}
            value={query}
            aria-expanded="true"
            aria-controls={`${ids}-list`}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={handleKeyDown}
          />
        </div>
        <div
          id={`${ids}-list`}
          className="clarity-jump-list"
          role="listbox"
          aria-label={copy.title}
        >
          {matches.map((destination, index) => (
            <div
              key={destination.id}
              id={`${ids}-${destination.id}`}
              className="clarity-jump-option"
              role="option"
              aria-selected={index === activeIndex}
              onPointerMove={() => setActive(index)}
              onClick={() => onChoose(destination.id)}
            >
              <span>{destination.label}</span>
              {destination.label !== destination.entryLabel && (
                <small>{destination.entryLabel}</small>
              )}
              {index === activeIndex && <CornerDownLeft aria-hidden="true" />}
            </div>
          ))}
        </div>
        {matches.length === 0 && (
          <p className="clarity-jump-empty" role="status">
            {copy.empty}
          </p>
        )}
        <p className="clarity-jump-hint">{copy.hint}</p>
      </div>
    </div>
  );
}
