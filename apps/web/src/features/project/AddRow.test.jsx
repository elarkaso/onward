import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AddRow } from './AddRow.jsx';

/** Rodič řídí `open` stejně jako v aplikaci. */
function Harness({ onSubmit = () => {}, onIndent, onOutdent, startOpen = false }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <AddRow
      label="Přidat úkol"
      ariaLabel="Název nového úkolu v oddílu Backlog"
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      onSubmit={onSubmit}
      onIndent={onIndent}
      onOutdent={onOutdent}
    />
  );
}

describe('AddRow', () => {
  it('opens the field (named after the section) and focuses it', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Přidat úkol' }));
    expect(
      screen.getByRole('textbox', { name: 'Název nového úkolu v oddílu Backlog' }),
    ).toHaveFocus();
  });

  it('Enter saves the trimmed title, clears the field and keeps it open for the next task', async () => {
    const onSubmit = vi.fn();
    render(<Harness startOpen onSubmit={onSubmit} />);
    const field = screen.getByRole('textbox');
    await userEvent.type(field, '  Domluvit elektrikáře {Enter}');
    expect(onSubmit).toHaveBeenCalledWith('Domluvit elektrikáře');
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    await userEvent.type(field, 'Druhý{Enter}');
    expect(onSubmit).toHaveBeenLastCalledWith('Druhý');
  });

  it('Esc closes the field and returns focus to the "Přidat úkol" button', async () => {
    render(<Harness startOpen />);
    await userEvent.type(screen.getByRole('textbox'), 'rozepsáno{Escape}');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Přidat úkol' })).toHaveFocus();
  });

  it('empty title is not saved and shows an error with a way out', async () => {
    const onSubmit = vi.fn();
    render(<Harness startOpen onSubmit={onSubmit} />);
    await userEvent.type(screen.getByRole('textbox'), '   {Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Název je povinný');
    expect(screen.getByRole('alert')).toHaveTextContent('Esc');
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    // psaní chybu zruší
    await userEvent.type(screen.getByRole('textbox'), 'a');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('Tab indents and Shift+Tab outdents the new row while typing, focus stays in the field', async () => {
    const onIndent = vi.fn();
    const onOutdent = vi.fn();
    render(<Harness startOpen onIndent={onIndent} onOutdent={onOutdent} />);
    const field = screen.getByRole('textbox');
    await userEvent.type(field, 'x{Tab}');
    expect(onIndent).toHaveBeenCalledTimes(1);
    expect(field).toHaveFocus();
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(onOutdent).toHaveBeenCalledTimes(1);
    expect(field).toHaveFocus();
  });

  it('without indent handlers Tab is left alone so keyboard users are never trapped', async () => {
    render(
      <>
        <Harness startOpen />
        <button type="button">další</button>
      </>,
    );
    await userEvent.type(screen.getByRole('textbox'), '{Tab}');
    expect(screen.getByRole('button', { name: 'další' })).toHaveFocus();
  });
});
