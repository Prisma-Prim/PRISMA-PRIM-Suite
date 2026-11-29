import type { ReactNode } from 'react';
import { render, type RenderOptions } from './render-with-interface-locale';

/**
 * The one interface App renders since the switch-over (#1548). App-level
 * tests written for both interfaces keep `describe.each(appInterfaces)`, so
 * their titles, which the slices' acceptance proofs cite, stay unchanged.
 */
export const appInterfaces = ['clarity'] as const;
export type AppInterface = (typeof appInterfaces)[number];

/**
 * Renders a historical business test, inside the explicit English interface
 * locale of `render`. App shows Clarity without any opt-in.
 */
export function renderInInterface(
  _appInterface: AppInterface,
  ui: ReactNode,
  options: RenderOptions = {},
) {
  return render(ui, options);
}
