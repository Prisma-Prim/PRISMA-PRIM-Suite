import { TriangleAlert } from 'lucide-react';

/**
 * One listed item whose stored data cannot be read: said in its place,
 * never selectable or answerable, so the readable items stay usable.
 */
export function UnreadableItem({ message }: Readonly<{ message: string }>) {
  return (
    <li className="clarity-agent-unreadable">
      <TriangleAlert aria-hidden="true" />
      <span>{message}</span>
    </li>
  );
}
