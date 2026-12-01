# Clarity interface

[#1530](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1530) lays the foundation of the Clarity interface chosen in [#1528](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1528): the tester switch, the design tokens and base components, and the frame that reaches every existing section. [ADR 0011](../../../../docs/adr/0011-clarity-interface-replaces-the-previous-design.md) records the decision. The current interface stays the default until the switch-over [#1548](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1548).

## Rules for every Clarity slice

- Import nothing from `src/production-shell/prisme/` or `public/prisme/`. Clarity owns its fonts, tokens, mark and components, so the switch-over can delete Prisme.
- Light background only. Scope every selector under `.clarity-frame` or a `clarity-` class; the current interface must render exactly as before.
- Every text lives in a `*.copy.ts` catalogue with Romanian, Russian, French and English; the catalogue coverage tests find it by file name.
- App keeps the permission gates, keys, drafts and callbacks. A Clarity screen reuses the existing transports and never decides authority.

## The switch

`interface-preference.ts` reads, sets and clears the browser choice (`prisma-prim.interface`); unavailable storage means the current interface. `InterfacePreferenceProvider` (mounted by `ApplicationRoot`) applies `?interface=clarity` or `?interface=current` once, removes the parameter and gives App the preference. App renders `ClarityFrame` instead of the current shell with the same composition. The frame's user menu offers the interface language and "Leave the Clarity interface"; the floating language selector steps aside while the frame is mounted.

## Replace a tab renderer

`clarity-entries.ts` maps each App section to one entry and tab. Until a slice migrates it, a tab uses `renderCurrentScreen`, which shows the current component. To migrate your tab:

1. Build the screen under `src/clarity/<area>/` with the base components below.
2. In `App.tsx`, give the section a `clarityContent` next to its unchanged `content`, composed with the same gates, key and callbacks:

   ```tsx
   sections.push({
     id: 'clients',
     ...prismeCopy.sections.clients,
     content: <ClientWorkspace key={key} {...props} />,
     clarityContent: <ClarityClients key={key} {...props} />,
   });
   ```

3. In `clarity-entries.ts`, change only your own tab: `{ destination: 'clients', render: renderClarityScreen }`. Do not touch `ClarityFrame.tsx` or another slice's tab.

Today is not an App section: pass your screen as `clarityOverview` to `ClarityFrame` in App, then set the `overview` tab to `renderClarityScreen`.

A view that exists only in Clarity, such as Finance › Payment proofs (#1544), is a section App pushes only while the preference is `clarity`, with `content: null`, its own id in `ApplicationSection['id']` and a tab in its entry. The current interface never receives it.

A Clarity-only destination can also be a `ClarityOnlyScreen` that App passes in `clarityScreens`, composed with the same gates as its sections, as the Settings console's home and Language and region are; add its id to `ClarityOnlyDestinationId`. The frame selects, mounts and places it like a section. An entry with `viewNavigation: 'screen'` draws its own list of views: the frame shows only its title, and each tab renderer receives the entry's offered views and the frame's link handler as its second argument.

The frame keeps the screen title, the row of views, mounting (hidden sections stay mounted, `mountWhenSelected` and `retainAfterSelection` as today), focus on the destination, Escape, the jump list and the protected-write hold. The section's `id` is the URL fragment and the focus destination, as in the current shell.

## Settings

Settings is a console ([#1546](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1546)): the sections the actor may open, grouped, on the left; the chosen section beside them; on phone the console's home (`#settings`) is the list and a section fills the screen with a way back. The console offers exactly the Settings destinations App composed, so a section appears only for actors App gives it to. Its tabs come from `settings/settings-registry.ts`, not from `clarity-entries.ts`.

To add or migrate a Settings section, change one row of `settingsSections`:

```ts
{ destination: 'catalogue', group: 'commercial', icon: ListChecks, screen: 'clarity' },
```

- `destination`: the App section id, or a Clarity-only screen App passes in `clarityScreens`.
- `group`: where the console lists it; add a group to `settingsGroups` and its name to `settings-console.copy.ts`.
- `screen`: `current` shows the current component with its own title until a slice migrates it; `clarity` shows the `clarityContent` App composed, under the console's section title (the section's label and description), so the screen starts with its content.

Language and region and the console's home are Clarity-only screens from `useSettingsConsoleScreens`.

The configuration sections of [#1547](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1547) live in `settings-config/`. Sales stages, Project templates (with the Mission Plans) and Procedure deadlines sit inside Requests, Projects and a Certification Case in the current interface; in Clarity they are sections App pushes only while the preference is `clarity`, with `content: null`, the same gates as their current place, `mountWhenSelected` and `retainAfterSelection`, and Projects drops its configuration there. Each screen reuses its owner's hook (`useSalesStageSettings`, `useServiceCatalogue`, `usePricingRules`, `useTariffVersions`, `useCompanyModel`, `useTemplateConfiguration`, `useDeadlineAdministration`), so both interfaces send the same commands.

## Missions and the mission space

Missions and audits ([#1540](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1540)) is `missions/ClarityMissions.tsx`: the Project list, its creation panels and the mission space of the opened Project. It renders the Projects session the current interface renders too (`project/use-project-workspace.ts`), so the directory, registration drafts and commands, requested opens and their lifetimes keep one owner. The mission space header keeps the existing lifecycle, owner and next-action owners in side panels that stay mounted while closed.

The mission space's views come from one table, `missions/mission-tabs.tsx`. Each row names the view (`id`, also its `project-<id>-tab` and `project-<id>-panel`), when it is offered (`available`), how it mounts and its `render`, which receives the opened Project, its copied Template plan, `openTask` and the section's callbacks. A view no slice migrated yet renders its current component. To migrate one, as #1541 does for Work, Applicability, Evidence and Review, replace only its row's `render`:

```tsx
{
  id: 'review',
  mount: 'hidden',
  available: (context) => pilotPlanOf(context.templatePlan) !== undefined,
  render: (context) => <ClarityResultReview {...context} />,
},
```

Tasks has no `render`: the screen keeps the Project Tasks mounted across Projects, as the current interface does, so their drafts survive opening another Project. `src/test/project-interface.tsx` holds the App test steps that differ between the two interfaces on these screens.

## Certification Case page

The Certification Cases live inside a Project, so their screen ([#1538](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1538)) has no tab of its own: `CertificationWorkspace` keeps the gate and the owner key and chooses `certification/ClarityCertification` while the preference is `clarity`, wherever the Project's Certification tab mounts it. Both interfaces share one owner, `useCertificationRegistry`, with every read, command, draft, retry and access recovery.

The page shows one Case: its header, the steps on the left and one step at a time beside them. `certification/case-steps.tsx` is the step registry, in the server's next-step order:

```ts
{
  id: 'recommendation',
  label: 'stepRecommendation',
  covers: ['recommendation'],
  recorded: (detail) => detail.recommendation !== null,
  state: (states) => states.recommendation,
  render: ({ registry, busy }) => (
    <ClarityClosing registry={registry} busy={busy} step="recommendation" />
  ),
},
```

- `covers` marks the step current when the Case's next step is one of them; earlier steps are done and later ones upcoming. On a closed Case, `recorded` marks a step done or never reached.
- `render` draws the step's body under the page's step heading, or returns `null` while the step waits for earlier ones. Findings and closing steps share their commands and drafts with the current interface.
- `caseRegisters` gives the document archive, exchanges, deadlines, re-verification items, dossier consistency and timeline their own views. The mission space supplies the Project's source list and exact PDF selection to the document archive.

## Render App in Clarity in a test

`src/test/app-interface.tsx` renders App through the real preference provider:

```tsx
import { appInterfaces, renderInInterface } from './test/app-interface';

describe.each(appInterfaces)('Clients in the %s interface', (appInterface) => {
  it('registers a Client', async () => {
    renderInInterface(appInterface, <App identity={identity} />);
  });
});
```

Until the switch-over, an App-level test of your functions runs in both interfaces; the switch-over removes `current` from `appInterfaces`. What differs in Clarity: the left menu `Primary navigation` lists entries, not sections; a screen with several views has a `<Entry> views` navigation; "Sign out" and the interface language (a group of four radio buttons, not the floating Select) are inside the `User menu` disclosure; the jump list opens with Ctrl K and is a dialog named "Go to a screen". A URL fragment (`/#clients`) selects a section in both interfaces.

## Open Clarity in a Playwright journey

`e2e/clarity.fixture.ts` opens a path with the opt-in parameter and waits for the frame:

```ts
import {
  isPhoneLayout,
  openClarity,
  openClarityEntry,
} from './clarity.fixture';

await openClarity(page, '/#clients');
await openClarityEntry(page, 'Tasks'); // left menu, or bottom bar and More on phone
```

Intercept every API read with `page.route('**/api/**', …)` and fictional data. Save screenshots through `test.info().outputPath(...)` and inspect the 1440 px and 390 px ones. `clarity-frame.acceptance.spec.ts` holds the frame journey; add your area's journey as `e2e/clarity-<area>.acceptance.spec.ts` so parallel slices never edit one spec file.

## Deals

[#1533](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1533) replaces the Deals tab with `deals/ClarityDeals.tsx`: the list and board of deals and one deal page. A deal is a read-side view of one Opportunity, never a stored object. The API module `apps/api/src/deal/` serves `GET /api/deals` (Commercial Intake's page, views and cursor, with each row's current stage) and `GET /api/deals/:opportunityId` (the facts of each stage from its owner). `deal-thread.ts` there holds the stage rule; a stage its owner refuses is "not available", whether or not records exist.

The page shows the header, the seven-stage thread, the Next step card and the selected stage's panel from the registry `dealStagePanels` in `deals/stage-panels.tsx`. To give a stage its commands (Costing and Offer in #1534, Contract and Delivery in #1535):

1. Write the panel under `deals/`, typed `DealStagePanel`. It receives the deal, its stage's `view` and the `context` App composed (Actor, identity, rejection and revalidation callbacks, navigation). Narrow `view` to your stage; the page shows a stage that is not available itself.
2. Reuse the owner's existing transports and components, and call `context.onDealChanged()` after each confirmed change, so the thread and the Next step card reread.
3. Replace only your stage's entry in `dealStagePanels`.
4. An Activity Log event that names an exact version opens the deal page at the stage listed for its kind in `requestedVersionStages` (`stage-panels.tsx`); the page selects that stage and hands the version to every panel as `context.requestedVersion`, numbered by its request. A kind with no stage there still opens in the current Request screens (`CommercialIntakeWorkspace`) inside the Deals screen ([#1570](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1570)). To bring yours to the page, add its kind, for example `contract_version: 'contract'`, and open `context.requestedVersion` in your panel when its `version.type` is yours.

### Costing and Offer stages

[#1534](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1534) gives the Costing and Offer stages their commands with the existing owners, each kept whole with its drafts, retries, receipts and permission states:

- `deals/CostingStage.tsx`: the stage's facts at a glance, then `ProfitabilityEstimatePanel` and `PricingSnapshotPanel`.
- `deals/OfferStage.tsx`: the Offer path from the deal read, then `offer/OfferWorkspace.tsx`, the one owner of the cover message preparation, the exact PDF and `OfferPanel` that the current Request detail renders too. It opens the exact Offer version an Activity Log event names.

Optional props make an owner fit a stage without changing the current interface: `onChanged`, called after each confirmed command so the page rereads the deal; `besideVersion`, which lays a decision out beside the exact version it decides (the estimate figures and profitability gauge beside the Director's decision; the Offer's exact representation, then its decision, simulated records and checks, then its facts); `openLatest`, which opens the latest estimate version first; `openVersion`, one request to open an exact version in place (`presentation/version-opening.ts`); and `onVersionOpenBlocked` (estimate), `onProtectedWorkChange` and `onWorkChange` (Offer), which tell the page when a write or an open Offer form holds the Next step command. When the current stage awaits a decision the actor may take, `pending-decision.ts` gives the Next step card a command that opens that stage at the exact version the deal read names, by its version identifier. The version already on screen keeps its drafts and downloads. Another version replaces one opened from the history or pinned by an Activity Log event, but never an open Offer form: the command waits until the form closes. A request ends once used, so returning to the stage opens the latest version, never the replaced pin. `deals/commercial-stages.css` tones them with the tokens under the stage's own class. `deals/commercial-stages.test-fixture.ts` is the fictional API of `App.clarity-deal-offer.test.tsx` and the `clarity-deal-offer` journey.

The Contract and Delivery entries (#1535) share `deals/AgreementStage.tsx`. It retains one `ContractPanel` owner across stage changes, showing the exact document beside the internal decision in Contract and the Project commands in Delivery. Validated receipts reread the deal through `context.onDealChanged()`. Contract Activity Log links open the exact version in Contract. The Linked Contracts view of a Project opens the linked agreement in that stage.

The Request stage embeds Commercial Intake's own detail through `CommercialIntakeWorkspace`'s `requestStage` presentation, so drafts, retries and receipts stay the existing ones. `src/test/deal-responses.ts` builds the deal reads from a Request fixture, and `src/test/deal-interface.tsx` holds the steps of Request App tests that differ between the two interfaces.

## Clients

[#1536](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1536) replaces the Clients tab with `clients/ClarityClients.tsx`: the active Company's directory, the Workspace search, registration in a side panel and the possible duplicates, then one dossier page per Client. Both interfaces share the owners in `client/`: `useClientWorkspace` (list, search, attachment, registration draft and retry key, selected dossier, union outcome) and `useClientDossier` (the dossier read, the correction draft with the version it observed and its retry key). The other parts stay the existing components: legal entities, correction history, duplicate review, union comparison and history, and the commercial, mission and Document overviews App composes.

The dossier page shows its identity, legal entities and status, then its views. Each part is mounted once and `viewParts` in `ClarityClientDossier.tsx` lists the views showing it, so a draft survives a change of view. Leaving a dossier only hides its page: a command already sent completes, and opening another Client replaces it. `src/test/client-interface.tsx` holds the steps of the Client App tests that differ between the interfaces, and `clients/clarity-clients.test-fixture.ts` is the fictional API of the App tests and the `clarity-clients` journey.

## Today

[#1532](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1532) renders Today with `today/ClarityToday.tsx`, passed as `clarityOverview`. It renders the existing owners, each once: the Company summary through `useCompanySummary` (shared with the current overview), the three decision queues through their `present` prop, `MyAttention`, `UpcomingDeadlines`, `OverdueTasksPanel`, `MultiCompanySummary`, the Request capture through `CommercialIntakeWorkspace`'s `requestCapture` presentation and the direct Contract through `ContractPanel`. A decision opens its existing review in a side panel. `today/work-order.ts` documents the order of work in order; it presents the lists the server returned and adds no priority rule. `today/clarity-today.test-fixture.ts` is the fictional API of the App tests and the `clarity-today` journey.

## Tasks

[#1542](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1542) renders the five Tasks views with `tasks/ClarityTaskViews.tsx` and `tasks/ClarityInternalTasks.tsx`. Each view keeps the current interface's read owner, now a hook both interfaces call: `useAssignedTasks` (My Tasks), `useTaskDiscovery` (Unassigned and Blocked), `useTeamTasks` (Team) and `useInternalTaskWorkspace` (Internal). A row's title opens `tasks/ClarityTaskPanel.tsx`; its Open button opens the Task in its Project as before.

The panel mounts `useProjectTaskOwner` (`project/use-project-task-owner.ts`), the owner `ProjectTasks` renders inside a Project, on the Task's Project with the Task requested: the same reads, drafts, commands, exact retries and access recovery. Its tabs show the Task with its moves and edit form, the existing `TaskResults`, the history, and the Project part, which creates a Task in that Project and holds the existing `TaskPlanning`. The Mission space slice ([#1541](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1541)) can present a Project's Tasks from the same owner. `tasks/clarity-tasks.test-fixture.ts` is the fictional API of the App tests and the `clarity-tasks` journey; `src/test/task-views-interface.ts` opens a Tasks view in either interface.

## Tokens and base components

`clarity-tokens.css` defines the tokens on `.clarity-frame`: surfaces and ink (`--clarity-bg`, `--clarity-surface`, `--clarity-ink`, `--clarity-muted`, `--clarity-line`), the single accent (`--clarity-accent`, `--clarity-accent-soft`, `--clarity-accent-text` for text on soft accent), status tones (`--clarity-success`, `--clarity-warning`, `--clarity-danger`, `--clarity-info` and their `-soft`), radii, shadows, `--clarity-touch-target` (44 px on phone) and the fonts `--clarity-font-body` and `--clarity-font-heading`. The prism sequence `--clarity-stage-1` to `--clarity-stage-7` is reserved for the seven deal stages.

| Need                      | Use                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Buttons                   | `ClarityButton` (`primary` only for the main action, `secondary`, `quiet`, `danger`)                             |
| Fields                    | `ClarityField` with `className="clarity-input"`; the shared `Select` takes the same id                           |
| Chips and status badges   | `ClarityBadge` with a `tone`; the text states the status                                                         |
| Cards                     | `ClarityCard`; with a `title` it is a named region                                                               |
| Lists and tables          | `ul.clarity-list`, `table.clarity-table` inside `div.clarity-table-wrap`                                         |
| Views of one screen       | `ClarityTabs` (links with their own URL)                                                                         |
| Side panel                | `ClaritySidePanel`: modal, Escape closes, focus returns to the opener; with `open` it stays mounted while closed |
| Confirmation              | `ClarityConfirmDialog`: starts on Cancel, the confirm button names the action                                    |
| Empty, loading and errors | `ClarityEmptyState`, `ClarityLoadingState` (`status`), `ClarityErrorState` (`alert`)                             |

Screens not migrated yet keep their own markup; zero-specificity rules in `clarity-frame.css` give their plain controls a quiet Clarity look until their slice replaces them.

## Screens outside the frame

The public welcome, the access states, the invitation entry and the ChatGPT callback window ([#1531](https://github.com/Prisma-Prim/PRISMA-PRIM-Suite/issues/1531)) come before the frame. Their owners keep the behaviour (`ApplicationRoot`, App's access states, `access-composition.tsx`, `WorkspaceInvitationEntry`, `WorkspaceInvitationAcceptance`, `ChatGptCallback`) and choose the `entry/` renderer when the preference is `clarity`. Each renders inside `ClarityPage`: one card on a light page whose root carries `clarity-frame` for the tokens and base components and `clarity-page` instead of the frame's layout. The page offers the four interface languages and claims the language control, so the floating selector steps aside. `src/test/entry-interface.tsx` holds the steps that differ between the two interfaces on these screens.

## Fonts

DM Sans and Manrope are served from `public/clarity/fonts` under the Clarity-owned families `Clarity DM Sans` and `Clarity Manrope`, with their SIL Open Font License notices. They are byte-identical copies of the unmodified variable fonts from [Google Fonts](https://github.com/google/fonts/tree/f2bd09badbc763d8757951d52deec29da27e85fb/ofl), commit `f2bd09badbc763d8757951d52deec29da27e85fb`:

| Local file    | Original source                    | SHA-256                                                            |
| ------------- | ---------------------------------- | ------------------------------------------------------------------ |
| `dm-sans.ttf` | `ofl/dmsans/DMSans[opsz,wght].ttf` | `8cd08d97e89c24d0aa92edd2f0f4c8ee6195eee9b7c9f154865a58b02f0c1c0d` |
| `manrope.ttf` | `ofl/manrope/Manrope[wght].ttf`    | `3ae11c49db0455a3cc33e37d380f20fdb8c7f8b41dc07625c177e3d87a9d6ae6` |
