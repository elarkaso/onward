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

describe('errorMessage: tarif (F1)', () => {
  it('limit tarifu Free radí placený tarif, limit serveru ne; zadržená data mají přednost', () => {
    const free = errorMessage({
      code: 'QUOTA_EXCEEDED',
      issues: [{ quota: 'tasks', plan: 'free' }],
    });
    const paid = errorMessage({
      code: 'QUOTA_EXCEEDED',
      issues: [{ quota: 'tasks', plan: 'paid' }],
    });
    expect(free).toMatch(/tarifu Free|Free plan/);
    expect(paid).toBe(errorMessage({ code: 'QUOTA_EXCEEDED' }));
    expect(
      errorMessage({ code: 'QUOTA_EXCEEDED', issues: [{ quota: 'retainedBytes', plan: 'free' }] }),
    ).toMatch(/koš|trash/i);
  });

  it('funkce placeného tarifu má vlastní text', () => {
    expect(errorMessage({ code: 'PLAN_REQUIRED' })).toMatch(/placenému tarifu|paid plan/);
  });
});
