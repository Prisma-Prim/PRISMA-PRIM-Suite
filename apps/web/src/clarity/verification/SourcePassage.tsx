import { ExternalLink, FileText } from 'lucide-react';
import { useId } from 'react';
import { ClarityButton } from '../components/ClarityButton';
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
    <figure className="clarity-source-passage" aria-labelledby={caption}>
      <figcaption id={caption}>
        {marker && tone !== 'citation' ? (
          <span
            className={`clarity-side-tag clarity-side-tag--${tone}`}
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
        className={`clarity-source-paper clarity-source-paper--${tone}`}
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
        <ClarityButton
          size="small"
          variant="quiet"
          onClick={original.open}
          disabled={original.disabled}
        >
          <ExternalLink aria-hidden="true" />
          {original.label}
        </ClarityButton>
      )}
    </figure>
  );
}
