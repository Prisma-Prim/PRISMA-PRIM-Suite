import { test } from './ui-chaos.fixture';
import { runBrowserSequences } from './browser-sequences.fixture';
import { clarityWorkingEvidenceSequenceAdapter } from './working-evidence-browser-sequences.fixture';

test.use({ actionTimeout: 20_000, chaosOwner: 'sequence' });

test('explores generated native Working Evidence action sequences [Clarity]', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await runBrowserSequences({
    page,
    info,
    adapter: clarityWorkingEvidenceSequenceAdapter,
  });
});
