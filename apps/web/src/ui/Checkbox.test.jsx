import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from './Checkbox.jsx';

describe('Checkbox', () => {
  it('open task: role=checkbox, unchecked, label tells to complete it', () => {
    render(<Checkbox checked={false} title="Objednat dlažbu" onChange={() => {}} />);
    const box = screen.getByRole('checkbox', { name: 'Dokončit: Objednat dlažbu' });
    expect(box).toHaveAttribute('aria-checked', 'false');
  });

  it('done task: checked, label tells to reopen it', () => {
    render(<Checkbox checked title="Objednat dlažbu" onChange={() => {}} />);
    const box = screen.getByRole('checkbox', { name: 'Znovu otevřít: Objednat dlažbu' });
    expect(box).toHaveAttribute('aria-checked', 'true');
  });

  it('click reports the NEW value and does not bubble to the row', async () => {
    const onChange = vi.fn();
    const onRowClick = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onRowClick}>
        <Checkbox checked={false} title="A" onChange={onChange} />
      </div>,
    );
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('disabled (archived project) cannot be toggled', async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} title="A" disabled onChange={onChange} />);
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Space on the focused checkbox toggles exactly once (native button behaviour)', async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} title="A" onChange={onChange} />);
    screen.getByRole('checkbox').focus();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
