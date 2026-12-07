import { describe, expect, it } from 'vitest';
import { errorMessage } from './errors.js';

describe('errorMessage: kvóty (TS46)', () => {
  const quota = (name) => errorMessage({ code: 'QUOTA_EXCEEDED', issues: [{ quota: name }] });

  it('zadržená data a potvrzení mají vlastní návod, ostatní kvóty obecný', () => {
    expect(quota('retainedBytes')).toMatch(/koš|trash/i);
    expect(quota('receipts')).not.toBe(quota('retainedBytes'));
    const generic = errorMessage({ code: 'QUOTA_EXCEEDED' });
    expect(quota('tasks')).toBe(generic);
    expect(generic).not.toBe(quota('retainedBytes'));
  });
});
