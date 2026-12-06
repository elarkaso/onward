import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShortcutSettings } from './settings.js';
import { useShortcuts } from './useShortcuts.js';

function Probe({ handlers, options = undefined }) {
  useShortcuts(handlers, options);
  return <input aria-label="pole" />;
}

describe('useShortcuts', () => {
  beforeEach(() => {
    useShortcutSettings.setState({ singleKeys: true });
  });

  it('fires single-key shortcuts outside text fields only', async () => {
    const onNew = vi.fn();
    render(<Probe handlers={{ n: onNew }} />);
    await userEvent.keyboard('n');
    expect(onNew).toHaveBeenCalledTimes(1);
    await userEvent.click(document.querySelector('input'));
    await userEvent.keyboard('n');
    expect(onNew).toHaveBeenCalledTimes(1); // psaní do pole zkratku nespustí
  });

  it('turning single-key shortcuts off (WCAG 2.1.4) keeps modifier shortcuts working', async () => {
    useShortcutSettings.setState({ singleKeys: false });
    const onNew = vi.fn();
    const onUndo = vi.fn();
    render(<Probe handlers={{ n: onNew, 'Control+z': onUndo }} />);
    await userEvent.keyboard('n');
    expect(onNew).not.toHaveBeenCalled();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('a handler returning false leaves the browser default; otherwise the key is claimed', async () => {
    const seen = [];
    const listener = (event) =>
      queueMicrotask(() => seen.push([event.key, event.defaultPrevented]));
    window.addEventListener('keydown', listener);
    render(<Probe handlers={{ x: () => false, j: () => {} }} />);
    await userEvent.keyboard('xj');
    window.removeEventListener('keydown', listener);
    expect(seen).toEqual([
      ['x', false],
      ['j', true],
    ]);
  });

  it('inFields shortcuts work while typing but still wait for an open dialog', async () => {
    const onPalette = vi.fn();
    const onNew = vi.fn();
    render(
      <Probe handlers={{ '$mod+k': onPalette, n: onNew }} options={{ inFields: ['$mod+k'] }} />,
    );
    await userEvent.click(document.querySelector('input'));
    await userEvent.keyboard('n{Control>}k{/Control}');
    expect(onPalette).toHaveBeenCalledTimes(1);
    expect(onNew).not.toHaveBeenCalled();

    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    await userEvent.keyboard('{Control>}k{/Control}');
    dialog.remove();
    expect(onPalette).toHaveBeenCalledTimes(1);
  });

  it('a $mod shortcut ignores single-key shortcuts being turned off', async () => {
    useShortcutSettings.setState({ singleKeys: false });
    const onPalette = vi.fn();
    render(<Probe handlers={{ '$mod+k': onPalette }} />);
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(onPalette).toHaveBeenCalledTimes(1);
  });
});
