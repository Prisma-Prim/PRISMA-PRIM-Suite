import { test } from './ui-chaos.fixture';
import { runBrowserSequences } from './browser-sequences.fixture';
import {
  alternateCertificationSequenceAdapter,
  certificationSequenceAdapter,
} from './certification-browser-sequences.fixture';

test.use({ actionTimeout: 20_000, chaosOwner: 'sequence' });

test('explores generated native Certification recommendation action sequences', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await runBrowserSequences({
    page,
    info,
    adapter: certificationSequenceAdapter,
  });
});

test('explores generated native Certification recommendation action sequences [Clarity]', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await runBrowserSequences({
    page,
    info,
    adapter: alternateCertificationSequenceAdapter,
  });
});
