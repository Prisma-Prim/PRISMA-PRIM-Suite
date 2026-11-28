import { ChevronRight } from 'lucide-react';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteBadge } from '../components/ClarteBadge';

export function ConfigDetailRow({
  title,
  version,
  marker,
  onOpen,
}: Readonly<{
  title: string;
  version: string;
  marker?: string;
  onOpen: () => void;
}>) {
  return (
    <ClarteButton
      variant="quiet"
      className="clarte-config-entry"
      onClick={onOpen}
    >
      <span className="clarte-config-entry-text">
        <strong>{title}</strong>
        <small>{version}</small>
      </span>
      {marker && <ClarteBadge tone="success">{marker}</ClarteBadge>}
      <ChevronRight aria-hidden="true" />
    </ClarteButton>
  );
}
