import { addDays, localDateString } from '@onward/domain';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShortcutSettings } from '../shortcuts/settings.js';
import { AddRow } from './AddRow.jsx';

/**
 * Rodič řídí `open` stejně jako v aplikaci.
 * @param {{ onSubmit?: (fields: { title: string, due: string | null, priority: string, repeat: unknown, labels: string[] }) => void, onIndent?: () => void, onOutdent?: () => void,
 *   startOpen?: boolean, quickParse?: boolean }} props
 */
function Harness({
  onSubmit = () => {},
  onIndent,
  onOutdent,
  startOpen = false,
  quickParse = false,
}) {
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
      quickParse={quickParse}
    />
  );
}

describe('AddRow', () => {
  beforeEach(() => {
    useShortcutSettings.setState({ quickParse: true });
  });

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
    expect(onSubmit).toHaveBeenCalledWith({
      title: 'Domluvit elektrikáře',
      due: null,
      priority: 'none',
      repeat: null,
      labels: [],
    });
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    await userEvent.type(field, 'Druhý{Enter}');
    expect(onSubmit).toHaveBeenLastCalledWith({
      title: 'Druhý',
      due: null,
      priority: 'none',
      repeat: null,
      labels: [],
    });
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

  describe('quick add (N10)', () => {
    const tomorrow = () => addDays(localDateString(), 1);

    it('shows what was recognized under the field and wires it to the input', async () => {
      render(<Harness startOpen quickParse />);
      const field = screen.getByRole('textbox');
      expect(screen.queryByText('Rozpoznáno:')).not.toBeInTheDocument();
      await userEvent.type(field, 'Zavolat elektrikáři zítra !!');
      expect(screen.getByText('Rozpoznáno:')).toBeInTheDocument();
      expect(screen.getByText('Zítra')).toBeInTheDocument();
      expect(screen.getByText('Střední')).toBeInTheDocument();
      const hint = screen.getByText('Rozpoznáno:').closest('[aria-live]');
      expect(hint).toHaveAttribute('aria-live', 'polite');
      expect(field.getAttribute('aria-describedby').split(' ')).toContain(hint.id);
    });

    it('submits the title with the parsed due date and priority', async () => {
      const onSubmit = vi.fn();
      render(<Harness startOpen quickParse onSubmit={onSubmit} />);
      const field = screen.getByRole('textbox');
      await userEvent.type(field, 'Zavolat elektrikáři zítra !!{Enter}');
      expect(onSubmit).toHaveBeenCalledWith({
        title: 'Zavolat elektrikáři',
        due: tomorrow(),
        priority: 'medium',
        repeat: null,
        labels: [],
      });
      expect(field).toHaveValue('');
      expect(screen.queryByText('Rozpoznáno:')).not.toBeInTheDocument();
    });

    it('"Ponechat v názvu" sends the raw title, keeps focus and lasts until the field is emptied', async () => {
      const onSubmit = vi.fn();
      render(<Harness startOpen quickParse onSubmit={onSubmit} />);
      const field = screen.getByRole('textbox');
      await userEvent.type(field, 'Zavolat zítra !!');
      await userEvent.click(screen.getByRole('button', { name: 'Ponechat v názvu' }));
      expect(screen.queryByText('Rozpoznáno:')).not.toBeInTheDocument();
      expect(field).toHaveFocus();
      await userEvent.type(field, '{Enter}');
      expect(onSubmit).toHaveBeenLastCalledWith({
        title: 'Zavolat zítra !!',
        due: null,
        priority: 'none',
        repeat: null,
        labels: [],
      });
      // po odeslání se rozpoznávání vrací
      await userEvent.type(field, 'Další pátek');
      expect(screen.getByText('Rozpoznáno:')).toBeInTheDocument();
    });

    it('with the setting off there is no hint and the raw title is sent', async () => {
      useShortcutSettings.setState({ quickParse: false });
      const onSubmit = vi.fn();
      render(<Harness startOpen quickParse onSubmit={onSubmit} />);
      await userEvent.type(screen.getByRole('textbox'), 'Zavolat zítra !!');
      expect(screen.queryByText('Rozpoznáno:')).not.toBeInTheDocument();
      await userEvent.keyboard('{Enter}');
      expect(onSubmit).toHaveBeenCalledWith({
        title: 'Zavolat zítra !!',
        due: null,
        priority: 'none',
        repeat: null,
        labels: [],
      });
    });

    it('a row without quickParse (e.g. a new section) never parses', async () => {
      const onSubmit = vi.fn();
      render(<Harness startOpen onSubmit={onSubmit} />);
      await userEvent.type(screen.getByRole('textbox'), 'Fáze zítra{Enter}');
      expect(onSubmit).toHaveBeenCalledWith({
        title: 'Fáze zítra',
        due: null,
        priority: 'none',
        repeat: null,
        labels: [],
      });
    });

    it('validates the final title: only tokens → treated as the title, not empty', async () => {
      const onSubmit = vi.fn();
      render(<Harness startOpen quickParse onSubmit={onSubmit} />);
      await userEvent.type(screen.getByRole('textbox'), 'zítra !!{Enter}');
      expect(onSubmit).toHaveBeenCalledWith({
        title: 'zítra !!',
        due: null,
        priority: 'none',
        repeat: null,
        labels: [],
      });
    });
  });
});
