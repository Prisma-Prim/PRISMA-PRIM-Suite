import { expect, it } from 'vitest';
import { assertEveryLocalizedCatalogCovered } from '../test/localized-catalog-coverage';

// Every Clarté catalogue, found by file name like the release coverage check.
const clarteCopyModules = import.meta.glob('./**/*.copy.ts', { eager: true });

it('has every Clarté frame and component text in the four interface languages', () => {
  expect(assertEveryLocalizedCatalogCovered(clarteCopyModules)).toEqual([
    'certification/clarte-certification.copy.ts#clarteCertificationMessages',
    'clarte-frame.copy.ts#clarteFrameMessages',
    'clients/clarte-clients.copy.ts#clarteClientMessages',
    'components/clarte-components.copy.ts#clarteComponentMessages',
    'deals/commercial-stages.copy.ts#commercialStageMessages',
    'deals/contract-stages.copy.ts#contractStageMessages',
    'deals/deals.copy.ts#dealMessages',
    'documents/clarte-documents.copy.ts#clarteDocumentsMessages',
    'entry/clarte-entry.copy.ts#clarteEntryMessages',
    'finance/clarte-finance.copy.ts#clarteFinanceMessages',
    'improvement/clarte-improvement.copy.ts#clarteImprovementMessages',
    'missions/clarte-missions.copy.ts#clarteMissionsMessages',
    'missions/mission-work.copy.ts#missionWorkMessages',
    'settings-config/settings-config.copy.ts#settingsConfigMessages',
    'settings/settings-access.copy.ts#settingsAccessMessages',
    'settings/settings-console.copy.ts#settingsConsoleMessages',
    'tasks/clarte-tasks.copy.ts#clarteTasksMessages',
    'today/clarte-today.copy.ts#clarteTodayMessages',
    'verification/verification.copy.ts#verificationMessages',
  ]);
});
