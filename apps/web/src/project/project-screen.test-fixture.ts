import { fireEvent, screen, within } from '@testing-library/react';
import { registrationForm, showProjectList } from '../test/project-interface';

function projects() {
  return screen.getByRole('region', { name: 'Projects' });
}

export function backToProjects() {
  showProjectList('clarity', projects());
}

export function beginRegistration(
  kind: 'preparatory' | 'template' = 'preparatory',
) {
  return registrationForm('clarity', projects(), kind);
}

export async function openRegistration(
  kind: 'preparatory' | 'template' = 'preparatory',
) {
  await screen.findByRole('button', { name: 'New Project' });
  return beginRegistration(kind);
}

export function closePanel() {
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }),
  );
}
