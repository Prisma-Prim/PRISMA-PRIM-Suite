import type { InterfacePreference } from '../clarity/interface-preference';
import { act, fireEvent, screen, within } from './render-with-interface-locale';

/** Contract commands live on the deal's Contract stage in Clarity. */
export async function openContractInInterface(
  appInterface: InterfacePreference,
  request: { subject: string | null; initialOpportunity: { title: string } },
) {
  const row = await screen.findByRole('button', {
    name:
      appInterface === 'current'
        ? new RegExp(
            `^${(request.subject ?? '').replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`,
            'u',
          )
        : request.initialOpportunity.title,
  });
  await act(async () => {
    fireEvent.click(row);
  });
  if (appInterface === 'clarity') {
    fireEvent.click(
      within(
        await screen.findByRole('list', { name: 'Deal stages' }),
      ).getByRole('button', { name: /Contract/u }),
    );
  }
}

/** Exact-version navigation opens the owning stage instead of the Request. */
export function contractVersionPlace(
  appInterface: InterfacePreference,
  originalText: string,
) {
  return appInterface === 'current'
    ? screen.findByText(originalText)
    : screen.findByRole('heading', { name: 'Contract', level: 3 });
}
