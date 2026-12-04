import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLocaleStore, useLocaleSync } from '../../i18n/index.js';
import { useUiStore } from '../../app/uiStore.js';
import { ShortcutsDialog } from '../shortcuts/ShortcutsDialog.jsx';

function App() {
  useLocaleSync();
  return <ShortcutsDialog />;
}

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState({ shortcutsOpen: true });
});

describe('LanguageSwitcher in D4', () => {
  it('offers the bilingual label and switches the UI and <html lang> to English', async () => {
    render(<App />);
    const dialog = await screen.findByRole('dialog', { name: 'Vzhled a klávesové zkratky' });
    expect(document.documentElement.lang).toBe('cs');

    const group = within(dialog).getByRole('radiogroup', { name: 'Jazyk / Language' });
    expect(within(group).getByRole('radio', { name: 'Podle systému' })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: 'Čeština' })).toBeChecked();

    await userEvent.click(within(group).getByRole('radio', { name: 'English' }));

    expect(useLocaleStore.getState().preference).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(
      await screen.findByRole('dialog', { name: 'Appearance and keyboard shortcuts' }),
    ).toBeInTheDocument();
    const english = screen.getByRole('radiogroup', { name: 'Jazyk / Language' });
    expect(within(english).getByRole('radio', { name: 'System' })).toBeInTheDocument();
    expect(within(english).getByRole('radio', { name: 'English' })).toBeChecked();
    expect(screen.getByRole('radiogroup', { name: 'Appearance' })).toBeInTheDocument();
  });
});
