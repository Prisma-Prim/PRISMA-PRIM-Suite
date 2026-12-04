import { useId, useRef, useState } from 'react';
import { useOperationalRiskCopy } from '../../operational-risk/operational-risk.copy';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityField } from '../components/ClarityField';
import { useClarityComponentCopy } from '../components/clarity-components.copy';
import { useModalFocus } from '../components/use-modal-focus';
import { useClarityImprovementCopy } from './clarity-improvement.copy';

export function ClarityRiskNotePicker({
  choices,
  onClose,
  onView,
}: Readonly<{
  choices: ReadonlyMap<string, string>;
  onClose: () => void;
  onView: (root: string) => void;
}>) {
  const copy = useOperationalRiskCopy();
  const text = useClarityImprovementCopy();
  const components = useClarityComponentCopy();
  const titleId = useId();
  const dialog = useRef<HTMLFormElement>(null);
  const [selected, setSelected] = useState('');
  const canView = choices.has(selected);
  const handleKeyDown = useModalFocus({
    container: dialog,
    onDismiss: onClose,
  });

  return (
    <div className="clarity-layer clarity-layer--center">
      <form
        ref={dialog}
        className="clarity-dialog clarity-improvement-form"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => {
          event.stopPropagation();
          handleKeyDown(event);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (canView) onView(selected);
        }}
      >
        <h2 id={titleId}>{text('pickNote')}</h2>
        {/* The shared dialog spaces its body; its footer holds the actions. */}
        <div className="clarity-dialog-body">
          <ClarityField label={text('noteChoice')}>
            {(field) => (
              <select
                {...field}
                className="clarity-input"
                value={canView ? selected : ''}
                onChange={(event) => setSelected(event.target.value)}
              >
                <option value="">{text('chooseNote')}</option>
                {Array.from(choices, ([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </ClarityField>
        </div>
        <div className="clarity-dialog-actions">
          <ClarityButton onClick={onClose}>{components.cancel}</ClarityButton>
          <ClarityButton type="submit" variant="primary" disabled={!canView}>
            {copy('viewStatement')}
          </ClarityButton>
        </div>
      </form>
    </div>
  );
}
