import {
  ArrowLeft,
  Check,
  Download,
  List,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  invalidField,
  blank,
  wrongText,
} from '../../certification/certification-fields';
import { CERTIFICATION_LIMITS } from '../../certification/certification-response';
import type { CaseStatus } from '../../certification/certification-response';
import { useConsistencyCopy } from '../../certification/certification-consistency.copy';
import { useExchangeCopy } from '../../certification/certification-exchanges.copy';
import {
  NextStepLabel,
  caseStepStates,
  statusLabel,
} from '../../certification/CertificationViews';
import {
  useCertificationRegistry,
  type CertificationRegistry,
  type CertificationWorkspaceProps,
} from '../../certification/use-certification-registry';
import type { CertificationCaseView } from '../../certification/certification-command';
import { dossierAnalysisAuthority } from '../../dossier-analysis/analysis-access';
import { useInterfaceLocale } from '../../localization/interface-locale';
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
import {
  caseRegisters,
  caseStepStatuses,
  caseSteps,
  landingStep,
  type CaseRegisterId,
  type CaseRegisterLabel,
  type CaseStepId,
  type CaseStepStatus,
  type NativeFormPrefill,
} from './case-steps';
import { applicationDraftValues, fillableFamily } from './agent-prefill';
import { ClarityAgentPrefill } from '../agent-review/ClarityAgentPrefill';
import { ApplicationPrefillShortcut } from './ClarityApplicationStep';
import { useAgentReviewCopy } from '../agent-review/agent-review.copy';
import type { AgentReviewAccess } from '../agent-review/use-agent-review-transport';
import { useClarityCertificationCopy } from './clarity-certification.copy';
import './clarity-certification.css';
import './clarity-case-workflow.css';

/** The step or register the Case page shows, pinned to the Case it was chosen on. */
type Shown = Readonly<{
  caseId: string;
  target:
    | {
        kind: 'step';
        id: CaseStepId;
        /** The agent proposal whose reviewed values stay beside the form. */
        prefill?: NativeFormPrefill;
      }
    | { kind: 'register'; id: CaseRegisterId };
}>;

/**
 * Missions and audits › a Project › Certification in Clarity (#1538): the
 * Project's Certification Cases, then one Case as a page with its ordered
 * steps, one step at a time. The owner, reads, commands, drafts and gates
 * are the Certification module's own; this screen only lays them out.
 */
export function ClarityCertification(
  props: CertificationWorkspaceProps & { scope: string },
) {
  const registry = useCertificationRegistry(props);
  return (
    <div className="clarity-certification">
      {registry.selectedId === undefined ? (
        <CaseList registry={registry} />
      ) : (
        <CasePage
          registry={registry}
          canPrefill={dossierAnalysisAuthority(props.actor)}
          projectTitle={props.projectTitle}
          projectSources={props.projectSources}
          access={props}
        />
      )}
      {registry.opening ? (
        <OpenCasePanel registry={registry} />
      ) : (
        registry.openFeedbackMessage()
      )}
    </div>
  );
}

function CaseList({
  registry,
  dialog,
}: {
  registry: CertificationRegistry;
  dialog?: { close: () => void };
}) {
  const { copy, list, busy, authority } = registry;
  const clarity = useClarityCertificationCopy();
  const { formatDate } = useInterfaceLocale();
  const refresh = (
    <ClarityButton
      variant="secondary"
      size="small"
      disabled={busy}
      onClick={() => void registry.loadList()}
    >
      <RefreshCw aria-hidden="true" />
      {copy('refresh')}
    </ClarityButton>
  );
  const actions = (
    <>
      {refresh}
      {authority.manage && list.status !== 'denied' && (
        <ClarityButton
          variant="primary"
          size="small"
          disabled={busy}
          onClick={() => {
            dialog?.close();
            registry.startOpening();
          }}
        >
          <Plus aria-hidden="true" />
          {copy('openToggle')}
        </ClarityButton>
      )}
    </>
  );
  const rows = (
    <>
      {list.status === 'loading' && (
        <ClarityLoadingState label={copy('loading')} />
      )}
      {list.status === 'denied' && <ClarityErrorState title={copy('denied')} />}
      {list.status === 'unavailable' && (
        <ClarityErrorState title={copy('listUnavailable')} />
      )}
      {list.status === 'error' && <ClarityErrorState title={copy('error')} />}
      {list.status === 'ready' &&
        (list.value.cases.length === 0 ? (
          <ClarityEmptyState title={copy('empty')} />
        ) : (
          <>
            <p className="clarity-certification-count">
              {formatMessage(clarity('casesCount'), {
                count: list.value.total,
              })}
            </p>
            <ul className="clarity-list clarity-certification-cases">
              {list.value.cases.map((item) => (
                <li key={item.id}>
                  <ShieldCheck
                    className="clarity-certification-case-icon"
                    aria-hidden="true"
                  />
                  <span className="clarity-certification-case-name">
                    {item.id === registry.selectedId ? (
                      <strong>{item.orderReference}</strong>
                    ) : (
                      <button
                        type="button"
                        className="clarity-certification-case-link"
                        disabled={busy}
                        onClick={(event) => {
                          dialog?.close();
                          void registry.openCase(item.id, {
                            trigger: event.currentTarget,
                          });
                        }}
                      >
                        {item.orderReference}
                      </button>
                    )}
                    <small>
                      {copy('standardValue')} · {copy('auditTypeValue')}
                    </small>
                    <small>
                      {item.clientLegalEntity.legalName} ·{' '}
                      {formatMessage(clarity('caseOpeningDate'), {
                        date: formatDate(item.openedAt),
                      })}
                    </small>
                  </span>
                  <span className="clarity-certification-case-next">
                    {copy('nextStep')}: <NextStepLabel step={item.nextStep} />
                  </span>
                  <span className="clarity-certification-case-status">
                    <ClarityBadge tone={statusTone(item.status)}>
                      {copy(statusLabel(item.status))}
                    </ClarityBadge>
                    {item.id === registry.selectedId && (
                      <ClarityBadge tone="info">
                        {clarity('currentCase')}
                      </ClarityBadge>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ))}
    </>
  );
  if (dialog)
    return (
      <ClaritySidePanel
        title={clarity('casesHeading')}
        icon={<ShieldCheck />}
        onClose={dialog.close}
        footer={actions}
      >
        {rows}
      </ClaritySidePanel>
    );
  return (
    <ClarityCard title={clarity('casesHeading')} actions={actions}>
      {rows}
    </ClarityCard>
  );
}

/** Opening a Case: the Client's legal entity and the order reference. */
function OpenCasePanel({ registry }: { registry: CertificationRegistry }) {
  const {
    copy,
    busy,
    entities,
    entityId,
    orderReference,
    openFeedback,
    openDescribedBy,
  } = registry;
  const formId = useId();
  return (
    <ClaritySidePanel
      title={copy('openTitle')}
      description={copy('openHelp')}
      icon={<ShieldCheck />}
      dismissible={!busy}
      onClose={registry.cancelOpening}
      footer={
        <>
          <ClarityButton
            variant="secondary"
            disabled={busy}
            onClick={registry.cancelOpening}
          >
            {copy('cancel')}
          </ClarityButton>
          <ClarityButton
            variant="primary"
            type="submit"
            form={formId}
            disabled={busy}
          >
            {openFeedback.status === 'saving'
              ? copy('saving')
              : copy('openSubmit')}
          </ClarityButton>
        </>
      }
    >
      <form
        id={formId}
        className="clarity-certification-open"
        aria-label={copy('openTitle')}
        noValidate
        onSubmit={registry.submitOpen}
      >
        {registry.openFeedbackMessage()}
        {entities?.status === 'loading' && (
          <ClarityLoadingState label={copy('legalEntitiesLoading')} />
        )}
        {(entities?.status === 'error' ||
          entities?.status === 'unavailable') && (
          <ClarityErrorState
            title={copy('legalEntitiesUnavailable')}
            action={
              <ClarityButton
                size="small"
                disabled={busy}
                onClick={() => void registry.loadEntities()}
              >
                {copy('retry')}
              </ClarityButton>
            }
          />
        )}
        {entities?.status === 'ready' && entities.value.length === 0 && (
          <ClarityEmptyState title={copy('legalEntitiesEmpty')} />
        )}
        <ClarityField label={copy('legalEntity')}>
          {(control) => (
            <Select
              id={control.id}
              value={entityId}
              placeholder={copy('selectLegalEntity')}
              disabled={busy || entities?.status !== 'ready'}
              invalid={invalidField(openDescribedBy, blank(entityId))}
              describedBy={openDescribedBy}
              options={
                entities?.status === 'ready'
                  ? entities.value.map((entity) => ({
                      value: entity.id,
                      label:
                        entity.taxId === null
                          ? entity.legalName
                          : `${entity.legalName} — ${copy('taxId')} ${entity.taxId}`,
                    }))
                  : []
              }
              onValueChange={registry.chooseEntity}
            />
          )}
        </ClarityField>
        <ClarityField label={copy('orderReference')}>
          {(control) => (
            <input
              id={control.id}
              className="clarity-input"
              value={orderReference}
              maxLength={CERTIFICATION_LIMITS.orderReference}
              disabled={busy}
              required
              aria-invalid={invalidField(
                openDescribedBy,
                wrongText(orderReference, CERTIFICATION_LIMITS.orderReference),
              )}
              aria-describedby={openDescribedBy}
              onChange={(event) =>
                registry.typeOrderReference(event.target.value)
              }
            />
          )}
        </ClarityField>
      </form>
    </ClaritySidePanel>
  );
}

function CasePage({
  registry,
  canPrefill,
  projectTitle,
  projectSources,
  access,
}: {
  registry: CertificationRegistry;
  canPrefill: boolean;
  projectTitle: string | undefined;
  projectSources: ReactNode;
  access: AgentReviewAccess;
}) {
  const { copy, busy, detail, caseView, selectedId, prefix, heading } =
    registry;
  // Held here, so the choice survives the reload that follows each command.
  const [shown, setShown] = useState<Shown | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const page = useRef<HTMLElement>(null);
  const lastOpened = useRef<string | undefined>(undefined);
  const readyCase = caseView?.caseDetail;
  useEffect(() => {
    if (readyCase === undefined || lastOpened.current === readyCase.id) return;
    lastOpened.current = readyCase.id;
    // The Case opens on its current step, unless a step of this Case was
    // already chosen before this effect ran.
    setShown((held) =>
      held?.caseId === readyCase.id
        ? held
        : {
            caseId: readyCase.id,
            target: { kind: 'step', id: landingStep(readyCase) },
          },
    );
    if (document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
    if (window.matchMedia?.('(max-width: 768px)').matches)
      page.current?.scrollIntoView?.({ block: 'start' });
  }, [readyCase, heading]);
  const reload = () => {
    if (selectedId !== undefined)
      void registry.openCase(selectedId, { reload: true });
  };
  return (
    <article
      ref={page}
      className="clarity-certification-page"
      aria-labelledby={caseView ? `${prefix}-case-title` : undefined}
      aria-label={caseView ? undefined : copy('title')}
    >
      <ClarityButton
        variant="quiet"
        size="small"
        className="clarity-certification-back"
        disabled={busy}
        onClick={registry.closeCase}
      >
        <ArrowLeft aria-hidden="true" />
        {copy('back')}
      </ClarityButton>
      {!caseView && registry.saved && (
        <p role="status">{copy('saveConfirmed')}</p>
      )}
      {detail?.status === 'loading' && (
        <ClarityLoadingState label={copy('caseLoading')} />
      )}
      {(detail?.status === 'error' ||
        detail?.status === 'unavailable' ||
        detail?.status === 'denied') && (
        <ClarityErrorState
          title={copy(detail.status === 'error' ? 'error' : detail.status)}
          action={
            detail.status === 'denied' ? undefined : (
              <ClarityButton size="small" disabled={busy} onClick={reload}>
                {copy('reload')}
              </ClarityButton>
            )
          }
        />
      )}
      {caseView && (
        <CaseContent
          registry={registry}
          view={caseView}
          canPrefill={canPrefill}
          onBrowse={() => setBrowsing(true)}
          projectTitle={projectTitle}
          projectSources={projectSources}
          access={access}
          onReload={reload}
          target={
            shown?.caseId === caseView.caseDetail.id
              ? shown.target
              : { kind: 'step', id: landingStep(caseView.caseDetail) }
          }
          onChoose={(target) =>
            setShown({ caseId: caseView.caseDetail.id, target })
          }
        />
      )}
      {browsing && (
        <CaseList
          registry={registry}
          dialog={{ close: () => setBrowsing(false) }}
        />
      )}
    </article>
  );
}

function CaseContent({
  registry,
  view,
  canPrefill,
  onBrowse,
  projectTitle,
  projectSources,
  access,
  onReload,
  target,
  onChoose,
}: {
  registry: CertificationRegistry;
  view: CertificationCaseView;
  canPrefill: boolean;
  onBrowse: () => void;
  projectTitle: string | undefined;
  projectSources: ReactNode;
  access: AgentReviewAccess;
  onReload: () => void;
  target: Shown['target'];
  onChoose: (target: Shown['target']) => void;
}) {
  const { copy, busy, prefix, authority, heading } = registry;
  const clarity = useClarityCertificationCopy();
  const exchangeCopy = useExchangeCopy();
  const consistencyCopy = useConsistencyCopy();
  const agentReviewCopy = useAgentReviewCopy();
  const { formatDate } = useInterfaceLocale();
  const detail = view.caseDetail;
  const stepBody = useRef<HTMLDivElement>(null);
  const states = caseStepStates(detail, copy);
  const statuses = caseStepStatuses(detail);
  const position = caseSteps.findIndex((step) =>
    step.covers.some((covered) => covered === detail.nextStep),
  );
  const download = registry.documents.registerPdfDownload(busy);
  const context = {
    registry,
    view,
    busy,
    reload: onReload,
    projectSources,
    access,
    openStep: (id: CaseStepId, prefill?: NativeFormPrefill) =>
      onChoose({ kind: 'step', id, ...(prefill ? { prefill } : {}) }),
  };
  const registerLabel = (label: CaseRegisterLabel) => {
    switch (label.catalogue) {
      case 'certification':
        return copy(label.key);
      case 'exchanges':
        return exchangeCopy(label.key);
      case 'consistency':
        return consistencyCopy(label.key);
      case 'agentReview':
        return agentReviewCopy(label.key);
    }
    return unexpectedLabel(label);
  };
  let body: ReactNode;
  let title: string;
  let lead: string | undefined;
  if (target.kind === 'step') {
    const step = caseSteps.find((entry) => entry.id === target.id);
    if (!step) throw new Error('Unknown Certification Case step.');
    title = copy(step.label);
    lead = step.state(states, detail);
    body = step.render(context);
  } else {
    const register = caseRegisters.find((entry) => entry.id === target.id);
    if (!register) throw new Error('Unknown Certification Case register.');
    title = registerLabel(register.label);
    body = register.render(context);
  }

  const stepContent = (
    <div
      ref={stepBody}
      className="clarity-certification-step-body"
      data-step={target.id}
    >
      {body ?? <ClarityEmptyState title={clarity('stepWaiting')} />}
    </div>
  );

  return (
    <>
      <header className="clarity-certification-head">
        <div className="clarity-certification-head-text">
          {/* The title names the standard; the summary identifies the Case. */}
          <h4
            id={`${prefix}-case-title`}
            ref={heading}
            tabIndex={-1}
            aria-describedby={`${prefix}-case-summary`}
          >
            {formatMessage(clarity('caseTitle'), {
              standard: copy('standardValue'),
            })}
          </h4>
          <p id={`${prefix}-case-summary`}>
            {[
              detail.orderReference,
              detail.clientLegalEntity.legalName,
              copy('auditTypeValue'),
              ...(projectTitle === undefined
                ? []
                : [
                    formatMessage(clarity('projectNamed'), {
                      title: projectTitle,
                    }),
                  ]),
            ].join(' · ')}
          </p>
          <p className="clarity-certification-meta">
            <ClarityBadge tone={statusTone(detail.status)}>
              {copy(statusLabel(detail.status))}
            </ClarityBadge>
            {position >= 0 && (
              <span>
                {formatMessage(clarity('stepPosition'), {
                  position: position + 1,
                  total: caseSteps.length,
                })}
              </span>
            )}
            <span>
              {formatMessage(clarity('caseOpened'), {
                date: formatDate(detail.openedAt),
                name: detail.openedBy.displayName,
              })}
            </span>
          </p>
        </div>
        <div className="clarity-certification-head-actions">
          {download && (
            <>
              <ClarityButton
                size="small"
                disabled={download.disabled || download.status === 'pending'}
                aria-describedby={`${prefix}-clarity-register-help`}
                onClick={download.onDownload}
              >
                <Download aria-hidden="true" />
                {clarity('registerPdf')}
              </ClarityButton>
              <span
                id={`${prefix}-clarity-register-help`}
                className="clarity-visually-hidden"
              >
                {copy('registerPdfHelp')}
              </span>
            </>
          )}
          <ClarityButton size="small" disabled={busy} onClick={onBrowse}>
            <List aria-hidden="true" />
            {clarity('browseCases')}
          </ClarityButton>
          <ClarityButton
            size="small"
            disabled={busy}
            aria-label={copy('reload')}
            title={copy('reload')}
            className="clarity-certification-reload"
            onClick={onReload}
          >
            <RefreshCw aria-hidden="true" />
          </ClarityButton>
        </div>
      </header>
      {download?.status === 'pending' && (
        <p role="status">{copy('registerPdfDownloading')}</p>
      )}
      {download?.status === 'failed' && (
        <p role="alert">{copy('registerPdfFailed')}</p>
      )}
      {download?.status === 'unavailable' && (
        <p role="alert">{copy('registerPdfUnavailable')}</p>
      )}
      {registry.saved && <p role="status">{copy('saveConfirmed')}</p>}
      {/* Where a plan exists, the restriction is shown beside the plan instead. */}
      {!authority.manage &&
        !(detail.status === 'open' && detail.stage1Plan !== null) && (
          <p className="certification-note">{copy('readOnly')}</p>
        )}
      {detail.status === 'rejected' && (
        <p className="certification-blocked">{copy('blockedClosed')}</p>
      )}
      {detail.status === 'refused' && (
        <p className="certification-blocked">{copy('caseRefusedNote')}</p>
      )}
      {detail.status === 'certified' && (
        <p className="certification-note">{copy('caseCertifiedNote')}</p>
      )}
      <div className="clarity-certification-console">
        <nav
          className="clarity-certification-rail"
          aria-label={clarity('stepsNavigation')}
        >
          <p
            className="clarity-certification-rail-title"
            id={`${prefix}-clarity-steps`}
          >
            {copy('steps')}
          </p>
          <ol
            className="clarity-certification-steps"
            aria-labelledby={`${prefix}-clarity-steps`}
          >
            {caseSteps.map((step, index) => {
              const status: CaseStepStatus =
                statuses.get(step.id) ?? 'upcoming';
              const selected = target.kind === 'step' && target.id === step.id;
              return (
                <li key={step.id} data-status={status}>
                  <button
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onChoose({ kind: 'step', id: step.id })}
                  >
                    <span
                      className="clarity-certification-step-dot"
                      aria-hidden="true"
                    >
                      {status === 'done' ? <Check /> : index + 1}
                    </span>
                    <span className="clarity-certification-step-text">
                      <b>{copy(step.label)}</b>
                      <small>{step.state(states, detail)}</small>
                    </span>
                    <span className="clarity-visually-hidden">
                      {clarity(statusKey(status))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p
            className="clarity-certification-rail-title"
            id={`${prefix}-clarity-registers`}
          >
            {clarity('registersGroup')}
          </p>
          <ul
            className="clarity-certification-registers"
            aria-labelledby={`${prefix}-clarity-registers`}
          >
            {caseRegisters.map((register) => {
              const Icon = register.icon;
              return (
                <li key={register.id}>
                  <button
                    type="button"
                    aria-current={
                      target.kind === 'register' && target.id === register.id
                        ? 'true'
                        : undefined
                    }
                    onClick={() =>
                      onChoose({ kind: 'register', id: register.id })
                    }
                  >
                    <Icon aria-hidden="true" />
                    <span>{registerLabel(register.label)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        {/* Not a region: the step's own sections are the named regions. */}
        <div className="clarity-certification-step">
          <header className="clarity-certification-step-head">
            <div>
              <h5>{title}</h5>
              {lead !== undefined && <p>{lead}</p>}
            </div>
            {target.kind === 'step' &&
              target.id === 'application' &&
              canPrefill &&
              authority.manage &&
              detail.status === 'open' &&
              detail.decision === null && (
                <ApplicationPrefillShortcut body={stepBody} busy={busy} />
              )}
          </header>
          {target.kind === 'step' && target.prefill ? (
            // The reviewed values stay beside the native form they fill.
            <div className="clarity-certification-step-prefill">
              <ClarityAgentPrefill
                access={access}
                draftId={target.prefill.draftId}
                onClose={() => onChoose({ kind: 'step', id: target.id })}
                {...(fillableFamily(target.prefill.family)
                  ? {
                      onFill: (fields) =>
                        registry.intake.prefillApplication(
                          applicationDraftValues(fields),
                        ),
                    }
                  : {})}
              />
              {stepContent}
            </div>
          ) : (
            stepContent
          )}
        </div>
      </div>
    </>
  );
}

function statusKey(status: CaseStepStatus) {
  switch (status) {
    case 'done':
      return 'stepDone';
    case 'current':
      return 'stepCurrent';
    case 'upcoming':
      return 'stepUpcoming';
    case 'notReached':
      return 'stepNotReached';
  }
  return unexpectedStatus(status);
}

function statusTone(status: CaseStatus): ClarityTone {
  switch (status) {
    case 'open':
      return 'info';
    case 'certified':
      return 'success';
    case 'rejected':
    case 'refused':
      return 'danger';
  }
  return unexpectedCaseStatus(status);
}

function unexpectedStatus(value: never): never {
  throw new Error(`Unexpected Certification step status: ${String(value)}`);
}

function unexpectedCaseStatus(value: never): never {
  throw new Error(`Unexpected Certification Case status: ${String(value)}`);
}

function unexpectedLabel(value: never): never {
  throw new Error(`Unexpected Certification register: ${String(value)}`);
}
