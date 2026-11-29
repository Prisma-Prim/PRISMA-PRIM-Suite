import { test } from './ui-chaos.fixture';
import { runBrowserSequences } from './browser-sequences.fixture';
import {
  clarityOperationalRiskSequenceAdapter,
  operationalRiskSequenceAdapter,
} from './operational-risk-browser-sequences.fixture';

test.use({ actionTimeout: 20_000, chaosOwner: 'sequence' });

test('explores generated native Operational Risk action sequences', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await runBrowserSequences({
    page,
    info,
    adapter: operationalRiskSequenceAdapter,
  });
});

test('explores generated native Operational Risk action sequences in Clarity', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await runBrowserSequences({
    page,
    info,
    adapter: clarityOperationalRiskSequenceAdapter,
  });
});
