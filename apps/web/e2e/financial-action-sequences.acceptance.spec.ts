import {
  FinanceBrowser,
  financeInterfaces,
  financeInterfaceTitle,
} from './finance-browser.fixture';
import { readFile, rename } from 'node:fs/promises';
import { type Route } from '@playwright/test';
import { expect, test, expectApiFailure } from './ui-chaos.fixture';
import { removeRoute } from './route-removal';
import {
  paymentIdentities,
  paymentObject,
  paymentText,
} from './payment-evidence-source.acceptance.fixture';
import {
  fillPaymentValues,
  paymentScreenshot,
  preparePaymentObservationCase,
} from './payment-observation.acceptance.fixture';
import { paymentCopy } from '../src/payment-observation/ui/payment-copy';
import { runBrowserSequences } from './browser-sequences.fixture';
import { paymentSequenceAdapter } from './payment-browser-sequences.fixture';
import { invoiceSequenceAdapter } from './invoice-browser-sequences.fixture';

for (const interfaceMode of financeInterfaces) {
  test.describe(financeInterfaceTitle[interfaceMode], () => {
    test('retains one native Payment outcome through lost reply, locale change and immediate repeated retry', async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      const finance = new FinanceBrowser(page, interfaceMode);
      const ready = await preparePaymentObservationCase(
        page,
        'Sequence-' + interfaceMode + '-' + info.project.name,
      );
      await page.route('**/api/**', (route) =>
        route.fallback({
          headers: {
            ...route.request().headers(),
            ...paymentIdentities.reader,
          },
        }),
      );
      await finance.start('/#payments');
      await finance.chooseCompany(ready.companyId);
      await finance.openView('payments');
      const workspace = finance.workspace('payments');
      const detail = finance.panel('payments');
      await workspace
        .getByRole('button', {
          name: paymentCopy.en.newObservation,
          exact: true,
        })
        .click();
      await detail
        .getByRole('button', {
          name: paymentCopy.en.selectSource + ' 1',
          exact: true,
        })
        .click();
      const panel = detail.locator('.payment-observation-panel');
      await fillPaymentValues(panel, 'en', '1255.00');
      const literal = await panel
        .getByRole('textbox', {
          name: paymentCopy.en.observationBasis,
          exact: true,
        })
        .inputValue();
      await panel.getByRole('checkbox').check();

      const sent: { body: string; key: string }[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          new URL(request.url()).pathname === '/api/payments'
        )
          sent.push({
            body: request.postData() ?? '',
            key: request.headers()['idempotency-key'] ?? '',
          });
      });
      let receipt: unknown;
      let dropped = false;
      const dropCommitted = async (route: Route) => {
        if (route.request().method() !== 'POST' || dropped)
          return route.fallback();
        dropped = true;
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        receipt = await response.json();
        expectApiFailure({
          page,
          request: route.request(),
          reason:
            'Native create committed; its first receipt is deliberately lost.',
        });
        await route.abort('connectionfailed');
      };
      await page.route('**/api/payments', dropCommitted);
      await panel
        .getByRole('button', { name: paymentCopy.en.create, exact: true })
        .click();
      await expect(panel.getByRole('alert')).toHaveText(
        paymentCopy.en.uncertain,
      );
      await finance.changeLocale('fr');
      await expect(
        panel.getByRole('textbox', {
          name: paymentCopy.fr.observationBasis,
          exact: true,
        }),
      ).toHaveValue(literal);
      await finance.expectCompanyDisabled('fr');
      expect(sent).toHaveLength(1);
      await removeRoute(page, '**/api/payments', dropCommitted);

      const replay = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/payments',
      );
      await panel
        .getByRole('button', { name: paymentCopy.fr.retrySame, exact: true })
        .evaluate((button) => {
          if (!(button instanceof HTMLButtonElement))
            throw new Error('Expected retry button');
          button.click();
          button.click();
        });
      expect(await (await replay).json()).toEqual(receipt);
      await expect(panel).toHaveCount(0);
      expect(sent).toHaveLength(2);
      const [original, retried] = sent;
      if (!original || !retried)
        throw new Error('Expected original and replay requests');
      expect(original.key).toMatch(/^[0-9a-f-]{36}$/iu);
      expect(retried).toEqual(original);
      const id = paymentText(paymentObject(receipt).paymentId);
      const current = await ready.read(
        '/payments/' + id,
        ready.companyId,
        paymentIdentities.reader,
      );
      expect(current).toMatchObject({
        payment: {
          id,
          revision: 1,
          state: 'DRAFT',
          values: {
            amountMinor: '125500',
            currency: 'MDL',
            effectiveOn: '2026-01-15',
            method: '  Manual notice <literal> Ș Ю 😀  ',
            observationBasis:
              '  Human declaration <script>literalObservation()</script> Ș Ю 😀  ',
          },
        },
        liveSource: {
          documentId: ready.source.documentId,
          documentVersionId: ready.source.documentVersionId,
          content: { representationId: ready.source.representationId },
        },
      });
      const inventory = await ready.read(
        '/payments',
        ready.companyId,
        paymentIdentities.reader,
      );
      expect(inventory.items).toHaveLength(1);
      await paymentScreenshot(page, info, 'sequence-payment-conserved-replay');
    });

    test.describe('generated financial sequences', () => {
      test.use({ chaosOwner: 'sequence' });
      if (interfaceMode === 'clarity') {
        test('replays Company switches with a Payment observation open and its reply held', async ({
          page,
        }, info) => {
          test.setTimeout(180_000);
          const width = info.project.name.endsWith('narrow')
            ? 'narrow'
            : 'desktop';
          // This path starts as the source-free reverser, reopens the recorded
          // observation before each switch, and delivers both reply outcomes.
          const replay = {
            UI_CHAOS_SEED: '1221',
            UI_SEQUENCE_REPLAY: `payment-observation@${width}~5~0`,
            UI_SEQUENCE_STEPS: '5',
            UI_SEQUENCE_BUDGET_MS: '120000',
          };
          const previous = Object.keys(replay).map(
            (key) => [key, process.env[key]] as const,
          );
          Object.assign(process.env, replay);
          try {
            await runBrowserSequences({
              page,
              info,
              adapter: paymentSequenceAdapter(interfaceMode),
            });
          } finally {
            for (const [key, value] of previous) {
              if (value === undefined) delete process.env[key];
              else process.env[key] = value;
            }
          }
          const path = info.outputPath('payment-observation-sequences.json');
          const replayPath = info.outputPath(
            'payment-company-switch-replay.json',
          );
          // The regular generated test owns the requested-seed evidence.
          await rename(path, replayPath);
          const report = paymentObject(
            JSON.parse(await readFile(replayPath, 'utf8')),
          );
          expect(report.coverage).toEqual({
            'return-to-inventory': 1,
            'open-recorded-observation': 2,
            'company-roundtrip-with-late-denied-payment-read': 1,
            'company-roundtrip-with-late-authorized-payment-read': 1,
          });
        });
      }
      test('explores generated native Payment action sequences', async ({
        page,
      }, info) => {
        test.setTimeout(180_000);
        await runBrowserSequences({
          page,
          info,
          adapter: paymentSequenceAdapter(interfaceMode),
        });
      });
      test('explores generated native Invoice Record action sequences', async ({
        page,
      }, info) => {
        test.setTimeout(180_000);
        await runBrowserSequences({
          page,
          info,
          adapter: invoiceSequenceAdapter(interfaceMode),
        });
      });
    });
  });
}
