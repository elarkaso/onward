import { createHash } from 'node:crypto';
import { render, screen, waitFor } from '@testing-library/react';
import { Button, Dialog, Modal } from 'react-aria-components';
import { describe, expect, it, vi } from 'vitest';
import caddyfile from '../../../Caddyfile?raw';

/**
 * TS1: CSP v Caddyfile povoluje styly jen ze souborů a <style> prvky, které vkládá React Aria,
 * podle hashe obsahu. Po aktualizaci React Aria se obsah může změnit; prohlížeč by styl
 * zablokoval jen tiše (a hlásil porušení CSP). Test vyvolá obě vložení (usePress všude,
 * usePreventScroll jen na iOS) a porovná hashe s Caddyfile.
 */
const csp = caddyfile.match(/Content-Security-Policy "([^"]+)"/)[1];
const styleSrc = csp
  .split(';')
  .map((directive) => directive.trim())
  .find((directive) => directive.startsWith('style-src '));
const hashSource = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

describe('CSP style-src (TS1)', () => {
  it('allows by hash every <style> that React Aria injects', async () => {
    // React Aria styl v testovacím prostředí nevkládá; mobilní cestu pouští jen na iOS.
    vi.stubEnv('NODE_ENV', 'production');
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('iPhone');

    render(
      <>
        <Button>Stisk</Button>
        <Modal isOpen>
          <Dialog aria-label="Dialog">Obsah</Dialog>
        </Modal>
      </>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(document.head.querySelectorAll('style')).toHaveLength(2));

    const styles = [...document.head.querySelectorAll('style')].map((style) => style.textContent);
    expect(styles.map(hashSource).filter((hash) => !styleSrc.includes(hash))).toEqual([]);
    vi.unstubAllEnvs();
  });
});
