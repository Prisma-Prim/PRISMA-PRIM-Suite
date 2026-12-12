import { repeatAcceptanceConfig } from '../../scripts/ci-repeat-tests.mjs';
import config from './playwright.acceptance.config.ts';

// Only for the subsequent Playwright processes of one acceptance guard.
export default repeatAcceptanceConfig(config);
