import { ChevronRight } from 'lucide-react';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityBadge } from '../components/ClarityBadge';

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
    <ClarityButton
      variant="quiet"
      className="clarity-config-entry"
      onClick={onOpen}
    >
      <span className="clarity-config-entry-text">
        <strong>{title}</strong>
        <small>{version}</small>
      </span>
      {marker && <ClarityBadge tone="success">{marker}</ClarityBadge>}
      <ChevronRight aria-hidden="true" />
    </ClarityButton>
  );
}
