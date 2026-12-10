import { describe, expect, it } from 'vitest';
import { errorMessage, importWarningText } from './errors.js';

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

describe('errorMessage: štítky (F3)', () => {
  it('limit různých štítků radí sloučit štítky, limit změny říká, kolik úkolů nejvýš', () => {
    const labels = errorMessage({
      code: 'QUOTA_EXCEEDED',
      issues: [{ quota: 'labels', plan: 'free' }],
    });
    expect(labels).toMatch(/štítky/);
    expect(labels).not.toBe(errorMessage({ code: 'QUOTA_EXCEEDED', issues: [{ plan: 'free' }] }));
    expect(
      errorMessage({ code: 'QUOTA_EXCEEDED', issues: [{ quota: 'labelTasks', limit: 5000 }] }),
    ).toMatch(/víc než 5000 úkolů/);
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

describe('importWarningText: štítky (F3)', () => {
  it('neplatný štítek a nadlimitní počet štítků mají vlastní text', () => {
    expect(importWarningText({ code: 'LABEL_IGNORED', line: 3 })).toMatch(/^Řádek 3: Štítku/);
    expect(importWarningText({ code: 'LABELS_TRUNCATED' })).toMatch(/10 štítků/);
  });
});
