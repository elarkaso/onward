import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  DomainError,
  PROJECT_VIEWS,
  dueSchema,
  idSchema,
  labelsSchema,
  nameSchema,
  noteSchema,
  normalizeRepeat,
  prioritySchema,
  rankAfter,
  repeatSchema,
  titleSchema,
} from '@onward/domain';
import { z } from 'zod';
import { readBackupLines } from '../http/backup-lines.js';
import { toDb } from './mapping.js';
import { TX_OPTIONS, recordOperation } from './run-command.js';
import { applyUsage, assertLabelCount, quotaError } from './usage.js';

const SORT = /** @type {const} */ ({ rank: 1, _id: 1 });
const BATCH_SIZE = 64;
const line = (record) => `${JSON.stringify(record)}\n`;
const invalid = (reason) => new DomainError('IMPORT_INVALID', reason, [{ reason }]);
const nextRank = (rank) => rankAfter(rank ? [{ _id: '', rank }] : [], undefined);
/** @typedef {import('mongodb').Db} Db */
/** @typedef {import('mongodb').MongoClient} MongoClient */
/** @typedef {import('./usage.js').Quotas} Quotas */

/**
 * Jeden snapshot, nejprve projekt a jeho oddíly, potom úkoly v pořadí klíčů.
 * @param {{client: MongoClient, db: Db}} mongo
 * @param {string} ownerId
 * @param {string} exportedAt
 * @param {AbortSignal} signal
 */
export async function* streamBackup({ client, db }, ownerId, exportedAt, signal) {
  const session = client.startSession({ snapshot: true });
  const options = { sort: SORT, batchSize: BATCH_SIZE, session, signal };
  try {
    yield line({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt });
    for await (const p of db.collection('projects').find({ ownerId }, options)) {
      yield line({
        kind: 'project',
        id: p._id,
        name: p.name,
        status: p.status,
        archivedAt: p.archivedAt ?? null,
        createdAt: p.createdAt,
        view: p.view ?? 'list',
        doneSectionId: p.doneSectionId ?? null,
      });
      const filter = { ownerId, projectId: p._id };
      const byProject = { ...options, hint: { ownerId: 1, projectId: 1, ...SORT } };
      for await (const s of db.collection('sections').find(filter, byProject)) {
        yield line({
          kind: 'section',
          id: s._id,
          name: s.name,
          collapsed: s.collapsed,
          archivedAt: s.archivedAt ?? null,
          createdAt: s.createdAt,
        });
      }
      for await (const t of db.collection('tasks').find(filter, byProject)) {
        yield line({
          kind: 'task',
          id: t._id,
          sectionId: t.sectionId,
          parentId: t.parentId ?? null,
          title: t.title,
          done: t.done,
          doneAt: t.doneAt ?? null,
          priority: t.priority,
          due: t.due,
          note: t.note,
          createdAt: t.createdAt,
          doneFromSectionId: t.doneFromSectionId ?? null,
          repeat: t.repeat ?? null,
          labels: t.labels ?? [],
        });
      }
    }
    yield line({ kind: 'end' });
  } finally {
    await session.endSession();
  }
}

const date = z.iso.datetime();
const header = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: date,
});
const record = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('project'),
    id: idSchema,
    name: nameSchema,
    status: z.enum(['active', 'archived']),
    archivedAt: date.nullable(),
    createdAt: date,
    view: z.enum(PROJECT_VIEWS),
    doneSectionId: idSchema.nullable(),
  }),
  z.object({
    kind: z.literal('section'),
    id: idSchema,
    name: nameSchema,
    collapsed: z.boolean(),
    archivedAt: date.nullable(),
    createdAt: date,
  }),
  z.object({
    kind: z.literal('task'),
    id: idSchema,
    sectionId: idSchema,
    parentId: idSchema.nullable(),
    title: titleSchema,
    done: z.boolean(),
    doneAt: date.nullable(),
    priority: prioritySchema,
    due: dueSchema,
    note: noteSchema,
    createdAt: date,
    doneFromSectionId: idSchema.nullable(),
    // F2: chybí v zálohách z doby před opakovanými úkoly.
    repeat: repeatSchema.nullable().default(null),
    // F3: chybí v zálohách z doby před štítky.
    labels: labelsSchema.default([]),
  }),
  z.object({ kind: z.literal('end') }),
]);

function projectEntry(project) {
  if (!project.activeSection) throw invalid('BROKEN_REFERENCE');
  const doneSection = project.data.doneSectionId
    ? project.sections.get(project.data.doneSectionId)
    : null;
  if (project.data.doneSectionId && (!doneSection || doneSection.archivedAt))
    throw invalid('BROKEN_REFERENCE');
  for (const t of project.tasks.values()) {
    if (
      !t.section ||
      (t.parent && (t.parent.section !== t.section || (t.parent.done && !t.done)))
    ) {
      throw invalid('BROKEN_REFERENCE');
    }
    if (t.done !== Boolean(t.doneAt)) throw invalid('INVALID_JSON');
  }
  // Tři značky a iterativní průchod: cykly i hluboké podstromy bez rekurze.
  for (const task of project.tasks.values()) {
    let t = task;
    while (t && !t.visit) {
      t.visit = 1;
      t = t.parent;
    }
    if (t?.visit === 1) throw invalid('BROKEN_REFERENCE');
    t = task;
    while (t?.visit === 1) {
      t.visit = 2;
      t = t.parent;
    }
  }
  return line({ c: 'projects', doc: { ...project.data, doneSectionId: doneSection?.id ?? null } });
}

// Do souboru putují validované záznamy, v paměti zůstávají jen vazby jednoho projektu.
async function* normalizeBackup(source, quotas, usage, signal) {
  const ids = new Set();
  const byteBudget =
    6 * quotas.noteBytes + 8192 * (quotas.projects + quotas.sections + quotas.tasks + 2);
  let hasHeader = false;
  let ended = false;
  let project;
  const add = (name, n = 1) => {
    usage[name] += n;
    if (usage[name] > quotas[name]) throw quotaError(name, quotas[name], quotas.plan);
  };
  const updatedAt = new Date().toISOString();
  for await (const raw of readBackupLines(source, byteBudget)) {
    signal.throwIfAborted();
    if (!hasHeader) {
      if (!header.safeParse(raw).success) throw invalid('NOT_ONWARD_EXPORT');
      hasHeader = true;
      continue;
    }
    if (ended) throw invalid('INVALID_JSON');
    const parsed = record.safeParse(raw);
    if (!parsed.success) throw invalid('INVALID_JSON');
    const entry = parsed.data;
    if (entry.kind === 'project' || entry.kind === 'end') {
      if (project) yield projectEntry(project);
      if (entry.kind === 'end') {
        ended = true;
        continue;
      }
      const { kind: _kind, id, ...doc } = entry;
      if (ids.has(id)) throw invalid('BROKEN_REFERENCE');
      add('projects');
      ids.add(id);
      project = {
        data: { ...doc, _id: randomUUID(), rev: 1, updatedAt },
        sections: new Map(),
        tasks: new Map(),
        ranks: new Map(),
        sectionRank: null,
        activeSection: false,
        taskCount: 0,
      };
      continue;
    }
    if (!project) throw invalid('BROKEN_REFERENCE');
    if (parsed.data.kind === 'section') {
      const { kind: _kind, id, ...fields } = parsed.data;
      if (project.tasks.size || project.sections.has(id)) throw invalid('BROKEN_REFERENCE');
      add('sections');
      const sectionId = randomUUID();
      project.sections.set(id, { id: sectionId, archivedAt: fields.archivedAt });
      project.activeSection ||= !fields.archivedAt;
      project.sectionRank = nextRank(project.sectionRank);
      yield line({
        c: 'sections',
        doc: {
          ...fields,
          _id: sectionId,
          projectId: project.data._id,
          rank: project.sectionRank,
          updatedAt,
        },
      });
      continue;
    }
    if (parsed.data.kind !== 'task') throw invalid('INVALID_JSON');
    const {
      kind: _kind,
      id,
      sectionId,
      parentId,
      doneFromSectionId,
      repeat: rawRepeat,
      labels,
      ...fields
    } = parsed.data;
    // F2: opakovaný úkol má termín (I11); chybějící dny / den v měsíci doplní termín.
    if (rawRepeat && !fields.due) throw invalid('INVALID_JSON');
    const repeat = rawRepeat ? normalizeRepeat(rawRepeat, fields.due) : null;
    const section = project.sections.get(sectionId);
    if (!section) throw invalid('BROKEN_REFERENCE');
    const nodeFor = (sourceId) => {
      let node = project.tasks.get(sourceId);
      if (!node) project.tasks.set(sourceId, (node = { id: randomUUID() }));
      return node;
    };
    const task = nodeFor(id);
    if (task.section) throw invalid('BROKEN_REFERENCE');
    add('tasks');
    add('noteBytes', Buffer.byteLength(fields.note));
    if (++project.taskCount > quotas.tasksPerProject)
      throw quotaError('tasksPerProject', quotas.tasksPerProject, quotas.plan);
    const parent = parentId ? nodeFor(parentId) : null;
    Object.assign(task, { section, parent, done: fields.done, doneAt: fields.doneAt });
    const group = parent ? `task:${parent.id}` : `section:${section.id}`;
    const rank = nextRank(project.ranks.get(group));
    project.ranks.set(group, rank);
    yield line({
      c: 'tasks',
      doc: {
        ...fields,
        _id: task.id,
        projectId: project.data._id,
        sectionId: section.id,
        parentId: parent?.id ?? null,
        rank,
        updatedAt,
        doneFromSectionId: project.sections.get(doneFromSectionId)?.id ?? null,
        ...(repeat ? { repeat } : {}),
        ...(labels.length ? { labels } : {}),
      },
    });
    if (labels.length) usage.labeled = true;
  }
  if (!ended) throw invalid('INVALID_JSON');
  if (!usage.projects) throw invalid('EMPTY');
}

/**
 * Nejprve ověřit celý stream, poté v jedné transakci přidat nové projekty po dávkách.
 * @param {{client: MongoClient, db: Db}} mongo
 * @param {{ownerId: string, source: Readable, quotas: Quotas, signal: AbortSignal,
 *   events?: import('../events/hub.js').EventHub, clientId?: string | null}} options
 *   N18: po potvrzení import oznámí nové projekty ostatním zařízením.
 */
export async function importBackup(
  { client, db },
  { ownerId, source, quotas, signal, events, clientId = null },
) {
  /** @type {import('../events/hub.js').ChangeEvent | null} */
  let event = null;
  const dir = await mkdtemp(join(tmpdir(), 'onward-backup-'));
  const path = join(dir, 'records');
  // `labeled`: F3, záloha obsahuje štítky (kvóta `labels` se ověří po vložení).
  const usage = { projects: 0, sections: 0, tasks: 0, noteBytes: 0, labeled: false };
  try {
    await pipeline(
      Readable.from(normalizeBackup(source, quotas, usage, signal), { objectMode: false }),
      createWriteStream(path, { mode: 0o600 }),
      { signal },
    );
    const result = await client.withSession((session) =>
      session.withTransaction(async () => {
        event = null;
        await applyUsage(db, ownerId, usage, session, quotas);
        const last = await db
          .collection('projects')
          .findOne({ ownerId }, { session, sort: { rank: -1 }, projection: { rank: 1 } });
        let rank = last?.rank ?? null;
        const projectIds = [];
        const batches = { projects: [], sections: [], tasks: [] };
        const flush = async (c) => {
          if (!batches[c].length) return;
          signal.throwIfAborted();
          await db.collection(c).insertMany(batches[c], { session });
          batches[c] = [];
        };
        const input = createReadStream(path, { signal });
        try {
          for await (const { c, doc } of readBackupLines(input)) {
            if (c === 'projects') {
              rank = nextRank(rank);
              doc.rank = rank;
              projectIds.push(doc._id);
            }
            batches[c].push(toDb(doc, ownerId));
            if (batches[c].length === BATCH_SIZE) await flush(c);
          }
        } finally {
          input.destroy();
        }
        for (const c of Object.keys(batches)) await flush(c);
        signal.throwIfAborted();
        if (usage.labeled) await assertLabelCount(db, ownerId, session, quotas);
        const opId = await recordOperation(db, session, {
          ownerId,
          type: 'data.import',
          at: new Date(),
          projectIds,
          before: [],
          backupImport: true,
          quotas,
        });
        // Projekty se vkládají s `rev: 1`.
        event = {
          ownerId,
          projectIds,
          rev: Object.fromEntries(projectIds.map((id) => [id, 1])),
          opId,
          clientId,
        };
        await events?.record(event, session);
        return {
          opId,
          projectIds,
          counts: { projects: usage.projects, sections: usage.sections, tasks: usage.tasks },
        };
      }, TX_OPTIONS),
    );
    if (event) events?.publish(event);
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
