import { ExternalLink, FileText } from 'lucide-react';
import { useId } from 'react';
import { ClarteButton } from '../components/ClarteButton';
import './verification.css';

export type Passage = Readonly<{
  text: string;
  span?: { start: number; end: number };
}>;

/** Shows the extracted text with only the validated citation span highlighted. */
export function SourcePassage({
  title,
  locator,
  passage,
  tone = 'citation',
  marker,
  original,
}: Readonly<{
  title: string;
  locator?: string;
  passage: Passage;
  tone?: 'citation' | 'first' | 'second';
  /** A letter naming the compared side; the colour alone never carries it. */
  marker?: string;
  original?: { label: string; open: () => void; disabled?: boolean };
}>) {
  const caption = useId();
  const { text, span } = passage;
  return (
    <figure className="clarte-source-passage" aria-labelledby={caption}>
      <figcaption id={caption}>
        {marker && tone !== 'citation' ? (
          <span
            className={`clarte-side-tag clarte-side-tag--${tone}`}
            aria-hidden="true"
          >
            {marker}
          </span>
        ) : (
          <FileText size={19} aria-hidden="true" />
        )}
        <div>
          <strong>{title}</strong>
          {locator && <small>{locator}</small>}
        </div>
      </figcaption>
      <blockquote
        className={`clarte-source-paper clarte-source-paper--${tone}`}
      >
        {span ? (
          <>
            {text.slice(0, span.start)}
            <mark>{text.slice(span.start, span.end)}</mark>
            {text.slice(span.end)}
          </>
        ) : (
          text
        )}
      </blockquote>
      {original && (
        <ClarteButton
          size="small"
          variant="quiet"
          onClick={original.open}
          disabled={original.disabled}
        >
          <ExternalLink aria-hidden="true" />
          {original.label}
        </ClarteButton>
      )}
    </figure>
  );
}
