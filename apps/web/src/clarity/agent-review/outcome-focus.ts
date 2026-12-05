/**
 * Whether focus fell back to the page. A confirmation that closes while the
 * write disables the control that opened it, a form that leaves once sent and
 * a reload that remounts or moves the acted-on item all drop focus there; the
 * screen then moves it to the outcome it shows where the member acted. Focus
 * a person placed on a control is never taken.
 */
export function focusFellToPage(): boolean {
  const focused = document.activeElement;
  return focused === null || focused === document.body;
}
