import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
} from '../../test/render-with-interface-locale';
import { ClarityBadge } from './ClarityBadge';
import { ClarityButton } from './ClarityButton';
import { ClarityCard } from './ClarityCard';
import { ClarityConfirmDialog } from './ClarityConfirmDialog';
import { ClarityField } from './ClarityField';
import { ClaritySidePanel } from './ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from './ClarityState';

function PanelHost() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ClarityButton onClick={() => setOpen(true)}>Open details</ClarityButton>
      {open && (
        <ClaritySidePanel
          title="Fictional record"
          description="Synthetic details"
          footer={<ClarityButton variant="primary">Save</ClarityButton>}
          onClose={() => setOpen(false)}
        >
          <ClarityField label="Name">
            {(control) => <input className="clarity-input" {...control} />}
          </ClarityField>
        </ClaritySidePanel>
      )}
    </>
  );
}

describe('Clarity side panel', () => {
  it('takes focus, keeps Tab inside, closes on Escape and returns focus', () => {
    render(<PanelHost />);
    const opener = screen.getByRole('button', { name: 'Open details' });
    opener.focus();
    fireEvent.click(opener);

    const panel = screen.getByRole('dialog', { name: 'Fictional record' });
    const close = screen.getByRole('button', { name: 'Close' });
    const save = screen.getByRole('button', { name: 'Save' });
    expect(panel).toHaveAttribute('aria-modal', 'true');
    expect(close).toHaveFocus();
    save.focus();
    fireEvent.keyDown(save, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(save).toHaveFocus();

    fireEvent.keyDown(save, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('keeps Tab among the visible controls when a hidden part holds others', () => {
    render(
      <ClaritySidePanel title="Fictional record" onClose={() => undefined}>
        <ClarityButton>Visible action</ClarityButton>
        <section hidden>
          <ClarityButton>Hidden action</ClarityButton>
        </section>
      </ClaritySidePanel>,
    );
    const close = screen.getByRole('button', { name: 'Close' });
    const visible = screen.getByRole('button', { name: 'Visible action' });
    visible.focus();
    fireEvent.keyDown(visible, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(visible).toHaveFocus();
  });
});

function RetainedPanelHost() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ClarityButton onClick={() => setOpen(true)}>Open draft</ClarityButton>
      <ClaritySidePanel
        title="Retained record"
        open={open}
        onClose={() => setOpen(false)}
      >
        <ClarityField label="Note">
          {(control) => <input className="clarity-input" {...control} />}
        </ClarityField>
      </ClaritySidePanel>
    </>
  );
}

describe('Clarity side panel kept mounted while closed', () => {
  it('hides when closed, keeps its contents and moves focus only while open', () => {
    render(<RetainedPanelHost />);
    const opener = screen.getByRole('button', { name: 'Open draft' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    opener.focus();
    fireEvent.click(opener);

    const panel = screen.getByRole('dialog', { name: 'Retained record' });
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'Fictional draft' },
    });
    fireEvent.keyDown(panel, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    fireEvent.click(opener);
    expect(screen.getByLabelText('Note')).toHaveValue('Fictional draft');
  });
});

describe('Clarity confirmation dialog', () => {
  it('starts on Cancel, cancels on Escape and confirms the named action', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(
      <ClarityConfirmDialog
        title="Withdraw the draft?"
        description="The draft stays in its history."
        confirmLabel="Withdraw draft"
        tone="danger"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const dialog = screen.getByRole('alertdialog', {
      name: 'Withdraw the draft?',
    });
    expect(dialog).toHaveAccessibleDescription(
      'The draft stays in its history.',
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw draft' }));
    expect(onConfirm).toHaveBeenCalledOnce();

    rerender(
      <ClarityConfirmDialog
        title="Withdraw the draft?"
        description="The draft stays in its history."
        confirmLabel="Withdraw draft"
        busy
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Withdraw draft' }),
    ).toBeDisabled();
  });
});

describe('Clarity field', () => {
  it('ties the label, hint and error to its control', () => {
    render(
      <ClarityField
        label="IDNO"
        hint="Thirteen digits."
        error="This IDNO is too short."
      >
        {(control) => <input className="clarity-input" {...control} />}
      </ClarityField>,
    );

    const input = screen.getByLabelText('IDNO');
    expect(input).toHaveAccessibleDescription(
      'Thirteen digits. This IDNO is too short.',
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('Clarity surfaces and states', () => {
  it('names a titled card and announces loading and errors only', () => {
    render(
      <>
        <ClarityCard
          title="Next steps"
          actions={<ClarityBadge>2</ClarityBadge>}
        >
          <ClarityEmptyState title="Nothing to do today" />
        </ClarityCard>
        <ClarityLoadingState />
        <ClarityErrorState
          title="The list is unavailable."
          action={<ClarityButton>Retry</ClarityButton>}
        />
        <ClarityBadge tone="success">Confirmed</ClarityBadge>
      </>,
    );

    expect(
      screen.getByRole('region', { name: 'Next steps' }),
    ).toHaveTextContent('Nothing to do today');
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The list is unavailable.',
    );
    expect(screen.getByText('Confirmed')).toHaveClass('clarity-badge--success');
  });
});
