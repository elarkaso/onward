import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShortcutSettings } from './settings.js';
import { useShortcuts } from './useShortcuts.js';

function Probe({ handlers }) {
  useShortcuts(handlers);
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
});
