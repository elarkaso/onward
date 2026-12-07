import { randomBytes } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

// TS47: měření projektu na kvótě účtu (5 000 úkolů, ~50 MB poznámek). Jen výpis, bez prahů,
// a jen na požádání: `npm run bench:reads` (v běžných testech se přeskakuje).
const ctx = useApp({ sessionKey: randomBytes(32) });

describe.skipIf(!process.env.TS47_BENCHMARK)('měření čtení projektu s 5 000 úkoly (TS47)', () => {
  it('zpoždění smyčky událostí a odezva načtení projektu, CSV a souhrnů', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('Velký');
    const { ownerId } = await ctx.mongo.db.collection('projects').findOne({ _id: id });
    // Přesně 10 000 bajtů ASCII na úkol: 5 000 úkolů = 50 000 000 B, pod kvótou 50 MiB.
    const note = 'Note about the task. '.repeat(500).slice(0, 10_000);
    const now = new Date();
    await ctx.mongo.db.collection('tasks').insertMany(
      Array.from({ length: 5000 }, (_, i) => ({
        _id: uuid(),
        ownerId,
        projectId: id,
        sectionId,
        parentId: null,
        rank: `r${String(i).padStart(6, '0')}`,
        title: `Úkol ${i}`,
        done: false,
        doneAt: null,
        priority: 'none',
        due: i % 4 ? null : '2026-12-01',
        note,
        createdAt: now,
        updatedAt: now,
      })),
    );

    const tick = () => new Promise((resolve) => setTimeout(resolve, 2));
    // `verify` dostane odpověď až po měření; odpověď se dál nedrží (desítky MB).
    const measure = async (label, url, verify) => {
      const histogram = monitorEventLoopDelay({ resolution: 1 });
      histogram.enable();
      await tick();
      const started = performance.now();
      // `inject` přímo: `Client` by odpověď parsoval ve stejném procesu a měření zkreslil.
      const res = await ctx.app.inject({ method: 'GET', url, headers: { cookie: client.cookie } });
      const elapsed = performance.now() - started;
      // Další tik časovače zachytí i blokující konec serializace odpovědi.
      await tick();
      histogram.disable();
      const ms = (ns) => Math.round(ns / 1e5) / 10;
      console.info(
        `[TS47] ${label}: ${Math.round(elapsed)} ms, ${(res.rawPayload.length / 1e6).toFixed(1)} MB, ` +
          `event loop delay max ${ms(histogram.max)} ms, p99 ${ms(histogram.percentile(99))} ms, ` +
          `mean ${ms(histogram.mean)} ms`,
      );
      expect(res.statusCode, url).toBe(200);
      verify(res);
    };

    await measure('GET /api/projects/:id', `/api/projects/${id}`, (res) =>
      expect(JSON.parse(res.body).tasks).toHaveLength(5000),
    );
    await measure('GET /api/projects/:id/export.csv', `/api/projects/${id}/export.csv`, (res) =>
      expect(res.headers['content-type']).toContain('text/csv'),
    );
    await measure('GET /api/projects', '/api/projects?today=2026-12-04', (res) =>
      expect(JSON.parse(res.body).projects[0].stats.allTasks).toBe(5000),
    );
  }, 120_000);
});
