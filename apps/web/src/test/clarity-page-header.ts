/**
 * The Clarity frame's page header (#1575): the screen title row and the slot
 * where a screen places its primary actions. App-level tests look for those
 * actions here, where the interface shows them, instead of anywhere on screen.
 */
export function clarityPageHeader(): HTMLElement {
  const header = document.querySelector('.clarity-screen-head');
  if (!(header instanceof HTMLElement))
    throw new Error('Expected the Clarity page header.');
  return header;
}
