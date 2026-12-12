import { expect, it } from 'vitest';
import { assertEveryLocalizedCatalogCovered } from '../test/localized-catalog-coverage';

// Every Clarity catalogue, found by file name like the release coverage check.
const clarityCopyModules = import.meta.glob('./**/*.copy.ts', { eager: true });

it('has every Clarity frame and component text in the four interface languages', () => {
  expect(assertEveryLocalizedCatalogCovered(clarityCopyModules)).toEqual([
    'agent-review/agent-review.copy.ts#agentReviewMessages',
    'agent-review/case-audio.copy.ts#caseAudioMessages',
    'certification/audit-preparation.copy.ts#auditPreparationMessages',
    'certification/clarity-certification.copy.ts#clarityCertificationMessages',
    'clarity-frame.copy.ts#clarityFrameMessages',
    'clients/clarity-clients.copy.ts#clarityClientMessages',
    'components/clarity-components.copy.ts#clarityComponentMessages',
    'deals/commercial-stages.copy.ts#commercialStageMessages',
    'deals/contract-stages.copy.ts#contractStageMessages',
    'deals/deals.copy.ts#dealMessages',
    'documents/clarity-documents.copy.ts#clarityDocumentsMessages',
    'entry/clarity-entry.copy.ts#clarityEntryMessages',
    'finance/clarity-finance.copy.ts#clarityFinanceMessages',
    'improvement/clarity-improvement.copy.ts#clarityImprovementMessages',
    'missions/clarity-missions.copy.ts#clarityMissionsMessages',
    'missions/mission-work.copy.ts#missionWorkMessages',
    'settings-config/settings-config.copy.ts#settingsConfigMessages',
    'settings/settings-access.copy.ts#settingsAccessMessages',
    'settings/settings-console.copy.ts#settingsConsoleMessages',
    'tasks/clarity-tasks.copy.ts#clarityTasksMessages',
    'today/clarity-today.copy.ts#clarityTodayMessages',
    'verification/verification.copy.ts#verificationMessages',
  ]);
});
