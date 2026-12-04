import type { Page } from '@playwright/test';
import { chooseBrowserLocale } from './access-interface.fixture';
import {
  assignmentMemberName,
  type AssignmentLocaleFixture,
} from '../src/access/company-assignment-localization.test-fixtures';
import { expect, test } from '@playwright/test';
import {
  assignmentBundleCases,
  assignmentCompanyName,
  assignmentCompanyReference,
  assignmentLocaleCases,
  assignmentMemberLabel,
  assignmentMemberReference,
  assignmentOtherCompanyReference,
  assignmentOtherMemberReference,
} from '../src/access/company-assignment-localization.test-fixtures';
import {
  assignmentRequestCounts,
  captureAssignmentState,
  deferredDecision,
  installAssignmentBoundary,
} from './company-assignment-localization.fixture';

// Intercepted App contract evidence. No live PostgreSQL or Clerk claim.
test.use({ locale: 'fr-FR' });

test.describe('clarity', () => {
  function team(page: Page) {
    return page.locator('#access');
  }

  function memberPanel(page: Page) {
    return page.getByRole('dialog', {
      name: assignmentMemberName,
      exact: true,
    });
  }

  function company(page: Page, locale: AssignmentLocaleFixture) {
    return memberPanel(page).getByRole('button', {
      name: `${assignmentCompanyName} — ${locale.reference} ${assignmentCompanyReference}`,
      exact: true,
    });
  }

  async function openMember(page: Page, locale: AssignmentLocaleFixture) {
    const row = team(page)
      .getByRole('row')
      .filter({
        hasText: `${assignmentMemberLabel} — ${locale.reference} ${assignmentMemberReference}`,
      });
    const member = row.getByRole('button', {
      name: assignmentMemberName,
      exact: true,
    });
    await member.focus();
    await expect(member).toBeFocused();
    await member.press('Enter');
    await expect(memberPanel(page)).toBeVisible();
  }

  for (const locale of assignmentLocaleCases) {
    test.describe(locale.locale, () => {
      test.beforeEach(async ({ page }) => {
        await page.addInitScript(
          (value) =>
            localStorage.setItem('prisma-prim.interface-locale', value),
          locale.locale,
        );
      });

      test('keeps the captured version and distinguishes duplicate member and Company labels', async ({
        page,
      }, testInfo) => {
        const state = await installAssignmentBoundary({ page });
        state.active = true;
        state.version = 'v1';
        await page.goto('/#access');
        await expect(
          team(page).getByText(
            `${assignmentMemberLabel} — ${locale.reference} ${assignmentOtherMemberReference}`,
            { exact: true },
          ),
        ).toBeVisible();
        await openMember(page, locale);
        const panel = memberPanel(page);
        await expect(
          panel.getByRole('button', {
            name: `${assignmentCompanyName} — ${locale.reference} ${assignmentOtherCompanyReference}`,
            exact: true,
          }),
        ).toBeVisible();
        await expect(company(page, locale)).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        for (const bundle of assignmentBundleCases)
          await expect(
            panel.getByRole('switch', {
              name: bundle.labels[locale.locale],
              exact: true,
            }),
          ).toBeVisible();
        const right = panel.getByRole('switch', {
          name: locale.director,
          exact: true,
        });
        await expect(right).toBeChecked();
        await expect(right).toHaveAccessibleDescription(`${locale.version} v1`);
        await expect(panel.getByText(locale.captured)).toBeVisible();
        const counts = assignmentRequestCounts({ state });
        await page.keyboard.press('Escape');
        const alternate =
          locale.locale === 'ro'
            ? assignmentLocaleCases[2]
            : assignmentLocaleCases[0];
        await chooseBrowserLocale(page, 'clarity', alternate.locale);
        await openMember(page, alternate);
        await expect(company(page, alternate)).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await expect(
          panel.getByRole('switch', { name: alternate.director, exact: true }),
        ).toHaveAccessibleDescription(`${alternate.version} v1`);
        expect(assignmentRequestCounts({ state })).toEqual(counts);
        await page.keyboard.press('Escape');
        await chooseBrowserLocale(page, 'clarity', locale.locale);
        await openMember(page, locale);
        await right.press('Space');
        await expect(panel.getByText(locale.revoked)).toBeVisible();
        await expect(right).not.toBeChecked();
        await right.press('Space');
        await expect(panel.getByText(locale.granted)).toBeVisible();
        await expect(right).toHaveAccessibleDescription(`${locale.version} v2`);
        await captureAssignmentState({
          page,
          testInfo,
          name: 'clarity-assignment-captured',
        });
        await right.press('Space');
        await expect(panel.getByText(locale.revoked)).toBeVisible();
        await expect(right).not.toBeChecked();
        expect(state.commands.map(({ method }) => method)).toEqual([
          'DELETE',
          'POST',
          'DELETE',
        ]);
        expect(new Set(state.commands.map(({ key }) => key)).size).toBe(3);
        expect(state.administrationReads).toBe(counts.administration + 3);
        expect(state.activityReads).toBe(counts.activity + 3);
        expect(state.actorReads).toBe(counts.actor);
      });

      test('preserves the exact rights retry after closing the member panel to change language', async ({
        page,
      }, testInfo) => {
        const state = await installAssignmentBoundary({ page });
        const pending = deferredDecision<'commit' | 'uncertain'>();
        state.nextMutation = pending;
        try {
          await page.goto('/#access');
          await openMember(page, locale);
          const panel = memberPanel(page);
          await panel
            .getByRole('switch', { name: locale.director, exact: true })
            .click();
          await expect.poll(() => state.commands.length).toBe(1);
          const counts = assignmentRequestCounts({ state });
          await page.keyboard.press('Escape');
          const alternate =
            locale.locale === 'fr'
              ? assignmentLocaleCases[1]
              : assignmentLocaleCases[2];
          await chooseBrowserLocale(page, 'clarity', alternate.locale);
          pending.resolve('uncertain');
          await expect
            .poll(() => state.administrationReads)
            .toBe(counts.administration + 1);
          await openMember(page, alternate);
          await expect(panel.getByRole('alert')).toHaveText(alternate.error);
          await expect(company(page, alternate)).toHaveAttribute(
            'aria-pressed',
            'true',
          );
          const retry = panel.getByRole('button', {
            name: new RegExp(alternate.grant, 'u'),
          });
          await expect(retry).toBeEnabled();
          expect(state.commands).toHaveLength(1);
          state.failNextAdministration = true;
          await retry.click();
          await expect(team(page).getByRole('alert')).toContainText(
            alternate.error,
          );
          await expect(team(page).getByText(alternate.granted)).toHaveCount(0);
          expect(state.commands).toHaveLength(2);
          expect(state.commands[1]).toEqual(state.commands[0]);
          const unrefreshedCounts = assignmentRequestCounts({ state });
          await chooseBrowserLocale(page, 'clarity', locale.locale);
          expect(assignmentRequestCounts({ state })).toEqual(unrefreshedCounts);
          await team(page)
            .getByRole('button', { name: locale.retry, exact: true })
            .click();
          await expect(panel.getByText(locale.granted)).toBeVisible();
          const right = panel.getByRole('switch', {
            name: locale.director,
            exact: true,
          });
          await expect(right).toHaveAccessibleDescription(
            `${locale.version} v2`,
          );
          expect(state.commands).toHaveLength(2);
          await right.click();
          await expect(panel.getByText(locale.revoked)).toBeVisible();
          expect(state.commands.map(({ method }) => method)).toEqual([
            'POST',
            'POST',
            'DELETE',
          ]);
          await captureAssignmentState({
            page,
            testInfo,
            name: 'clarity-assignment-retried',
          });
        } finally {
          pending.resolve('uncertain');
        }
      });

      test('shows loading, read error, retry and empty administration in the selected language', async ({
        page,
      }, testInfo) => {
        const state = await installAssignmentBoundary({ page });
        const pending = deferredDecision<'ready' | 'failure' | 'empty'>();
        state.nextAdministration = pending;
        try {
          await page.goto('/#access');
          await expect(team(page).getByRole('status')).toHaveText(
            locale.loading,
          );
          await expect.poll(() => state.administrationReads).toBe(1);
          pending.resolve('failure');
          await expect(team(page).getByRole('alert')).toContainText(
            locale.error,
          );
          state.availableTargets = false;
          await team(page).getByRole('button', { name: locale.retry }).click();
          await expect(team(page).getByText(locale.empty)).toBeVisible();
          await expect(
            team(page).getByRole('button', { name: assignmentMemberName }),
          ).toHaveCount(0);
          expect(state.administrationReads).toBe(2);
          expect(state.commands).toHaveLength(0);
          await captureAssignmentState({
            page,
            testInfo,
            name: 'clarity-assignment-empty',
          });
        } finally {
          pending.resolve('failure');
        }
      });
    });
  }

  test('defaults to Romanian and drops a pending grant after Workspace denial', async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() =>
      localStorage.setItem('prisma-prim.interface-locale', 'unsupported'),
    );
    const state = await installAssignmentBoundary({ page });
    state.denySessionRead = true;
    const pending = deferredDecision<'commit' | 'uncertain'>();
    state.nextMutation = pending;
    try {
      await page.goto('/#access');
      const [romanian, , french] = assignmentLocaleCases;
      await expect(page.locator('html')).toHaveAttribute('lang', 'ro');
      await openMember(page, romanian);
      await memberPanel(page)
        .getByRole('switch', { name: romanian.director, exact: true })
        .click();
      await expect.poll(() => state.commands.length).toBe(1);
      await page.keyboard.press('Escape');
      await chooseBrowserLocale(page, 'clarity', french.locale);
      const beforeRetirement = assignmentRequestCounts({ state });
      await page
        .getByRole('button', { name: 'Vérifier la révocation des sessions' })
        .click();
      await expect(team(page)).toHaveCount(0);
      pending.resolve('commit');
      await expect.poll(() => state.settledMutations).toBe(1);
      expect(state.commands).toHaveLength(1);
      expect(state.activityReads).toBe(beforeRetirement.activity);
      expect(state.administrationReads).toBe(beforeRetirement.administration);
      await expect(page.getByText(french.granted)).toHaveCount(0);
      await captureAssignmentState({
        page,
        testInfo,
        name: 'clarity-assignment-retired',
      });
    } finally {
      pending.resolve('commit');
    }
  });
});
