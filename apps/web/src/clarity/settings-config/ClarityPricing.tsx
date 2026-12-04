import { Info, Plus, RefreshCw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  FeedbackMessage as RuleFeedback,
  Instant,
  usePricingRules,
  type PricingWorkspaceProps,
  type RuleVersion,
} from '../../pricing-configuration/PricingConfigurationWorkspace';
import {
  currencies,
  FeedbackMessage as TariffFeedback,
  readCurrency,
  useTariffVersions,
  type TariffVersion,
} from '../../pricing-configuration/TariffVersionPanel';
import { usePricingConfigurationCopy } from '../../pricing-configuration/pricing-configuration.copy';
import { useTariffVersionCopy } from '../../pricing-configuration/tariff-version.copy';
import { formatMessage } from '../../localization/messages';
import { Select } from '../../presentation/Select';
import { ClarityBadge, type ClarityTone } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityField } from '../components/ClarityField';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useSettingsConfigCopy } from './settings-config.copy';
import './settings-config.css';

type VersionState = RuleVersion['state'];

const stateTones = {
  CURRENT: 'success',
  SCHEDULED: 'info',
  SUPERSEDED: 'neutral',
} as const satisfies Record<VersionState, ClarityTone>;

/** The publication form a definite answer closes; a refusal keeps it open. */
function useClosingForm(feedback: { kind: string } | undefined) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(feedback);
  if (feedback !== seen) {
    setSeen(feedback);
    if (feedback?.kind === 'published' || feedback?.kind === 'unchanged')
      setOpen(false);
  }
  return [open, setOpen] as const;
}

/**
 * Pricing in the Settings console (EX-073 to EX-076): the Pricing Rule
 * versions and the Tariff versions of each Offering, current, scheduled and
 * history, each published from a side panel through the existing commands.
 */
export function ClarityPricing(props: PricingWorkspaceProps) {
  return (
    <div className="clarity-config">
      <ClarityPricingRules {...props} />
      <ClarityTariffVersions {...props} />
    </div>
  );
}

function Validity({
  version,
  words,
  startLabel = words.from,
}: Readonly<{
  version: Pick<RuleVersion, 'effectiveFrom' | 'effectiveTo' | 'supersession'>;
  words: {
    from: string;
    until: string;
    openEnded: string;
    takenOverFrom: string;
  };
  startLabel?: string;
}>) {
  return (
    <span className="clarity-settings-cell-stack">
      <span>
        {startLabel} <Instant value={version.effectiveFrom} />{' '}
        {version.effectiveTo ? (
          <>
            {words.until} <Instant value={version.effectiveTo} />
          </>
        ) : (
          words.openEnded
        )}
      </span>
      {version.supersession && (
        <small>
          {words.takenOverFrom}{' '}
          <Instant value={version.supersession.supersededFrom} />
        </small>
      )}
    </span>
  );
}

function StateBadges({
  state,
  isHead,
  stateLabels,
  headMarker,
}: Readonly<{
  state: VersionState;
  isHead: boolean;
  stateLabels: Record<VersionState, string>;
  headMarker: string;
}>) {
  return (
    <span className="clarity-config-badges">
      <ClarityBadge tone={stateTones[state]}>{stateLabels[state]}</ClarityBadge>
      {isHead && <ClarityBadge tone="accent">{headMarker}</ClarityBadge>}
    </span>
  );
}

function VersionsTable({
  label,
  columns,
  rows,
}: Readonly<{
  label: string;
  columns: readonly string[];
  rows: readonly { id: string; cells: readonly ReactNode[] }[];
}>) {
  return (
    <div className="clarity-table-wrap">
      <table className="clarity-table clarity-config-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {row.cells.map((cell, index) => (
                <td key={index} data-label={columns[index]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function uniqueVersions<T extends { id: string }>(
  current: T | null,
  scheduled: T[],
  versions: T[],
) {
  return [
    ...new Map(
      [...(current ? [current] : []), ...scheduled, ...versions].map(
        (version) => [version.id, version],
      ),
    ).values(),
  ];
}

function PricingReload({
  label,
  onClick,
  disabled = false,
  retry = false,
}: Readonly<{
  label: string;
  onClick: () => void;
  disabled?: boolean;
  retry?: boolean;
}>) {
  return (
    <ClarityButton
      variant={retry ? 'secondary' : 'quiet'}
      size="small"
      className={retry ? undefined : 'clarity-config-icon-action'}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <RefreshCw aria-hidden="true" />
      {retry && label}
    </ClarityButton>
  );
}

function ClarityPricingRules(props: PricingWorkspaceProps) {
  const copy = usePricingConfigurationCopy();
  const config = useSettingsConfigCopy();
  const rules = usePricingRules(props);
  const { view, draft, setDraft, feedback, pending, unresolved, zone } = rules;
  const [publishing, setPublishing] = useClosingForm(feedback);
  if (rules.denied) return <ClarityErrorState title={copy.denied} />;
  const head = view.kind === 'ready' ? view.scope.headVersionNumber : null;
  const versions =
    view.kind === 'ready'
      ? uniqueVersions(view.scope.current, view.scheduled, view.versions)
      : [];
  const pendingRetry = pending ? undefined : unresolved;
  const columns = [
    config.columnVersion,
    config.columnLabel,
    config.columnValidity,
    config.columnState,
  ];
  const row = (version: RuleVersion) => ({
    id: version.id,
    cells: [
      <strong key="version">{copy.versionName(version.versionNumber)}</strong>,
      <span key="label" className="clarity-settings-cell-stack">
        <span>{version.label}</span>
        <small>{copy.provenanceLabels[version.provenance]}</small>
      </span>,
      <Validity
        key="validity"
        version={version}
        words={copy}
        startLabel={version.state === 'SCHEDULED' ? copy.takesOver : copy.from}
      />,
      <StateBadges
        key="state"
        state={version.state}
        isHead={version.versionNumber === head}
        stateLabels={copy.stateLabels}
        headMarker={copy.headMarker}
      />,
    ],
  });
  return (
    <>
      <ClarityCard
        title={copy.versionsList}
        actions={
          <>
            <PricingReload
              label={copy.reload}
              disabled={view.kind === 'loading'}
              onClick={rules.reload}
              retry={view.kind === 'error' || view.kind === 'changing'}
            />
            {rules.canPublish && (
              <ClarityButton
                variant="quiet"
                size="small"
                className="clarity-config-soft"
                disabled={view.kind !== 'ready'}
                onClick={() => setPublishing(true)}
              >
                <Plus aria-hidden="true" />
                {copy.publishTitle}
              </ClarityButton>
            )}
          </>
        }
      >
        <aside className="clarity-config-notice" aria-label={copy.noticeLabel}>
          <Info aria-hidden="true" />
          <div>
            <strong>{copy.illustrativeMarker}</strong>{' '}
            <span>{formatMessage(config.browserZone, { zone })}</span>
          </div>
        </aside>
        {!publishing && feedback && <RuleFeedback feedback={feedback} />}
        {!publishing && pendingRetry && (
          <div className="clarity-settings-alert" role="alert">
            <p>{copy.uncertain}</p>
            <ClarityButton onClick={() => void rules.send(pendingRetry)}>
              {copy.retryPublication}
            </ClarityButton>
          </div>
        )}
        {view.kind === 'loading' && (
          <ClarityLoadingState label={copy.currentLoading} />
        )}
        {view.kind === 'error' && (
          <ClarityErrorState title={copy.versionsError} />
        )}
        {view.kind === 'changing' && (
          <ClarityErrorState title={copy.versionsChanging} />
        )}
        {view.kind === 'ready' && (
          <>
            {versions.length ? (
              <VersionsTable
                label={copy.versionsList}
                columns={columns}
                rows={versions.map(row)}
              />
            ) : (
              <p className="clarity-settings-hint">{copy.noCurrent}</p>
            )}
            {view.olderPage === 'loading' && (
              <p className="clarity-settings-status" role="status">
                {copy.olderLoading}
              </p>
            )}
            {view.olderPage === 'error' && (
              <p className="clarity-settings-alert" role="alert">
                {copy.olderError}
              </p>
            )}
            {view.nextCursor && (
              <div className="clarity-settings-actions">
                <ClarityButton
                  size="small"
                  disabled={view.olderPage === 'loading'}
                  onClick={() =>
                    view.nextCursor && void rules.loadOlder(view.nextCursor)
                  }
                >
                  {copy.showOlder}
                </ClarityButton>
              </div>
            )}
          </>
        )}
      </ClarityCard>
      {publishing && (
        <ClaritySidePanel
          title={copy.publishTitle}
          description={
            head === null ? copy.publishFirst : copy.publishAfterHead(head)
          }
          dismissible={!pending && !unresolved}
          onClose={() => setPublishing(false)}
        >
          <form
            className="clarity-settings-form"
            noValidate
            onSubmit={(event) => void rules.submit(event)}
          >
            <p className="clarity-settings-hint">{copy.fixedRule}</p>
            <p className="clarity-settings-hint">{copy.illustrativeDetail}</p>
            {feedback && <RuleFeedback feedback={feedback} />}
            {pendingRetry && (
              <div className="clarity-settings-alert" role="alert">
                <p>{copy.uncertain}</p>
                <ClarityButton onClick={() => void rules.send(pendingRetry)}>
                  {copy.retryPublication}
                </ClarityButton>
              </div>
            )}
            <ClarityField label={copy.label} hint={copy.labelHelp}>
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  value={draft.label}
                  required
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      label: event.target.value,
                    }))
                  }
                />
              )}
            </ClarityField>
            <ClarityField label={copy.effectiveFrom(zone)}>
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  type="datetime-local"
                  step={1}
                  value={draft.effectiveFrom}
                  required
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      effectiveFrom: event.target.value,
                    }))
                  }
                />
              )}
            </ClarityField>
            <ClarityField label={copy.effectiveTo(zone)}>
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  type="datetime-local"
                  step={1}
                  value={draft.effectiveTo}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      effectiveTo: event.target.value,
                    }))
                  }
                />
              )}
            </ClarityField>
            <div className="clarity-settings-actions">
              <ClarityButton
                type="submit"
                variant="primary"
                disabled={
                  pending || unresolved !== undefined || view.kind !== 'ready'
                }
              >
                {copy.publish}
              </ClarityButton>
            </div>
          </form>
        </ClaritySidePanel>
      )}
    </>
  );
}

function ClarityTariffVersions(props: PricingWorkspaceProps) {
  const copy = useTariffVersionCopy();
  const config = useSettingsConfigCopy();
  const tariffs = useTariffVersions(props);
  const {
    offerings,
    offeringId,
    view,
    draft,
    setDraft,
    feedback,
    pending,
    unresolved,
    companyId,
    zone,
  } = tariffs;
  const [publishing, setPublishing] = useClosingForm(feedback);
  if (tariffs.denied) return <ClarityErrorState title={copy.denied} />;
  const selected =
    offerings.kind === 'ready'
      ? offerings.items.find((item) => item.id === offeringId)
      : undefined;
  const head = view.kind === 'ready' ? view.scope.headVersionNumber : null;
  const versions =
    view.kind === 'ready'
      ? uniqueVersions(view.scope.current, view.scheduled, view.versions)
      : [];
  const pendingRetry = pending ? undefined : unresolved;
  const columns = [
    config.columnVersion,
    config.columnAmount,
    config.columnTax,
    config.columnValidity,
    config.columnState,
  ];
  const row = (version: TariffVersion) => ({
    id: version.id,
    cells: [
      <strong key="version">{copy.versionName(version.versionNumber)}</strong>,
      <span key="amount" className="clarity-settings-cell-stack">
        <strong>
          {copy.amount({
            unitAmount: version.unitAmount,
            currency: version.currency,
            unit: version.unit,
          })}
        </strong>
        <small>
          {copy.provenanceLabels[version.provenance]} · {copy.provisionalMarker}
        </small>
      </span>,
      <span key="tax" className="clarity-settings-cell-stack">
        <span>
          {copy.taxRate({
            taxRatePercent: version.taxRatePercent,
            taxLabel: version.taxLabel,
          })}
        </span>
        <small>{copy.noFiscalValidity}</small>
      </span>,
      <Validity key="validity" version={version} words={copy} />,
      <StateBadges
        key="state"
        state={version.state}
        isHead={version.versionNumber === head}
        stateLabels={copy.stateLabels}
        headMarker={copy.headMarker}
      />,
    ],
  });
  const text = (
    field: 'unit' | 'unitAmount' | 'taxRatePercent' | 'taxLabel',
    label: string,
    hint: string,
    decimal = false,
  ) => (
    <ClarityField label={label} hint={hint}>
      {(control) => (
        // A decimal is entered as text, never type=number, so the exact
        // string the owner typed is what the grammar checks and sends.
        <input
          {...control}
          className="clarity-input"
          type="text"
          inputMode={decimal ? 'decimal' : undefined}
          autoComplete="off"
          spellCheck={decimal ? false : undefined}
          value={draft[field]}
          required
          onChange={(event) => {
            const value = event.target.value;
            setDraft((current) => ({ ...current, [field]: value }));
          }}
        />
      )}
    </ClarityField>
  );
  return (
    <>
      <ClarityCard
        title={copy.title}
        actions={
          selected && (
            <>
              <PricingReload
                label={copy.reload}
                disabled={view.kind === 'loading'}
                onClick={tariffs.reload}
                retry={view.kind === 'error' || view.kind === 'changing'}
              />
              {tariffs.canPublish && (
                <ClarityButton
                  variant="quiet"
                  size="small"
                  className="clarity-config-soft"
                  disabled={view.kind !== 'ready'}
                  onClick={() => setPublishing(true)}
                >
                  <Plus aria-hidden="true" />
                  {copy.publishTitle}
                </ClarityButton>
              )}
            </>
          )
        }
      >
        <aside className="clarity-config-notice" aria-label={copy.noticeLabel}>
          <Info aria-hidden="true" />
          <div>
            <strong>{copy.illustrativeMarker}</strong>{' '}
            <span>{formatMessage(config.browserZone, { zone })}</span>
          </div>
        </aside>
        {offerings.kind === 'loading' && (
          <ClarityLoadingState label={copy.offeringsLoading} />
        )}
        {offerings.kind === 'error' && (
          <ClarityErrorState
            title={copy.offeringsError}
            action={
              <ClarityButton
                onClick={() =>
                  companyId && void tariffs.loadOfferings(companyId)
                }
              >
                {copy.reloadOfferings}
              </ClarityButton>
            }
          />
        )}
        {offerings.kind === 'ready' && offerings.items.length === 0 && (
          <ClarityEmptyState title={copy.offeringsEmpty} />
        )}
        {offerings.kind === 'ready' && offerings.items.length > 0 && (
          <div className="clarity-config-offering">
            <ClarityField label={copy.offering}>
              {(control) => (
                <Select
                  id={control.id}
                  describedBy={control['aria-describedby']}
                  value={offeringId ?? ''}
                  placeholder={copy.chooseOffering}
                  options={offerings.items.map((item) => ({
                    value: item.id,
                    label: copy.offeringOption({
                      name: item.serviceDefinition.name,
                      code: item.serviceDefinition.code,
                      commercialLabel: item.commercialLabel,
                    }),
                  }))}
                  onValueChange={tariffs.chooseOffering}
                />
              )}
            </ClarityField>
            {offerings.nextCursor && (
              <ClarityButton
                size="small"
                disabled={offerings.morePage === 'loading'}
                onClick={() =>
                  companyId &&
                  offerings.nextCursor &&
                  void tariffs.loadOfferings(companyId, offerings.nextCursor)
                }
              >
                {copy.showMoreOfferings}
              </ClarityButton>
            )}
          </div>
        )}
        {offerings.kind === 'ready' && offerings.morePage === 'loading' && (
          <p className="clarity-settings-status" role="status">
            {copy.moreOfferingsLoading}
          </p>
        )}
        {offerings.kind === 'ready' && offerings.morePage === 'error' && (
          <p className="clarity-settings-alert" role="alert">
            {copy.moreOfferingsError}
          </p>
        )}
        {offerings.kind === 'ready' &&
          offerings.items.length > 0 &&
          !selected && (
            <p className="clarity-settings-hint">{copy.chooseOfferingPrompt}</p>
          )}
        {selected && (
          <>
            {!publishing && feedback && <TariffFeedback feedback={feedback} />}
            {!publishing && pendingRetry && (
              <div className="clarity-settings-alert" role="alert">
                <p>{copy.uncertain}</p>
                <ClarityButton onClick={() => void tariffs.send(pendingRetry)}>
                  {copy.retryPublication}
                </ClarityButton>
              </div>
            )}
            {view.kind === 'loading' && (
              <ClarityLoadingState label={copy.currentLoading} />
            )}
            {view.kind === 'error' && (
              <ClarityErrorState title={copy.versionsError} />
            )}
            {view.kind === 'changing' && (
              <ClarityErrorState title={copy.versionsChanging} />
            )}
            {view.kind === 'ready' && (
              <>
                {versions.length ? (
                  <VersionsTable
                    label={copy.versionsTitle}
                    columns={columns}
                    rows={versions.map(row)}
                  />
                ) : (
                  <p className="clarity-settings-hint">{copy.noCurrent}</p>
                )}
                {view.olderPage === 'loading' && (
                  <p className="clarity-settings-status" role="status">
                    {copy.olderLoading}
                  </p>
                )}
                {view.olderPage === 'error' && (
                  <p className="clarity-settings-alert" role="alert">
                    {copy.olderError}
                  </p>
                )}
                {view.nextCursor && (
                  <div className="clarity-settings-actions">
                    <ClarityButton
                      size="small"
                      disabled={view.olderPage === 'loading'}
                      onClick={() =>
                        view.nextCursor &&
                        void tariffs.loadOlder(view.nextCursor)
                      }
                    >
                      {copy.showOlder}
                    </ClarityButton>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </ClarityCard>
      {publishing && selected && (
        <ClaritySidePanel
          title={copy.publishTitle}
          description={
            head === null ? copy.publishFirst : copy.publishAfterHead(head)
          }
          dismissible={!pending && !unresolved}
          onClose={() => setPublishing(false)}
        >
          <form
            className="clarity-settings-form"
            noValidate
            onSubmit={(event) => void tariffs.submit(event)}
          >
            {feedback && <TariffFeedback feedback={feedback} />}
            {pendingRetry && (
              <div className="clarity-settings-alert" role="alert">
                <p>{copy.uncertain}</p>
                <ClarityButton onClick={() => void tariffs.send(pendingRetry)}>
                  {copy.retryPublication}
                </ClarityButton>
              </div>
            )}
            <p className="clarity-settings-hint">{copy.illustrativeDetail}</p>
            {text('unit', copy.unit, copy.unitHelp)}
            {text('unitAmount', copy.unitAmount, copy.unitAmountHelp, true)}
            <ClarityField label={copy.currency}>
              {(control) => (
                <Select
                  id={control.id}
                  describedBy={control['aria-describedby']}
                  value={draft.currency}
                  placeholder={copy.chooseCurrency}
                  options={currencies.map((currency) => ({
                    value: currency,
                    label: currency,
                  }))}
                  onValueChange={(value) => {
                    const currency = readCurrency(value);
                    setDraft((current) => ({ ...current, currency }));
                  }}
                  required
                />
              )}
            </ClarityField>
            {text(
              'taxRatePercent',
              copy.taxRatePercent,
              copy.taxRatePercentHelp,
              true,
            )}
            {text('taxLabel', copy.taxLabel, copy.taxLabelHelp)}
            <ClarityField label={copy.effectiveFrom(zone)}>
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  type="datetime-local"
                  step={1}
                  value={draft.effectiveFrom}
                  required
                  onChange={(event) => {
                    const effectiveFrom = event.target.value;
                    setDraft((current) => ({ ...current, effectiveFrom }));
                  }}
                />
              )}
            </ClarityField>
            <ClarityField label={copy.effectiveTo(zone)}>
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  type="datetime-local"
                  step={1}
                  value={draft.effectiveTo}
                  onChange={(event) => {
                    const effectiveTo = event.target.value;
                    setDraft((current) => ({ ...current, effectiveTo }));
                  }}
                />
              )}
            </ClarityField>
            <div className="clarity-settings-actions">
              <ClarityButton
                type="submit"
                variant="primary"
                disabled={
                  pending || unresolved !== undefined || view.kind !== 'ready'
                }
              >
                {copy.publish}
              </ClarityButton>
            </div>
          </form>
        </ClaritySidePanel>
      )}
    </>
  );
}
