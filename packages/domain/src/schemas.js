import { z } from 'zod';
import { DEFAULT_SECTION_NAME } from './commands/projects.js';
import { labelSchema, labelsSchema } from './labels.js';
import { repeatInputSchema } from './repeat.js';

/** Limity délek (architektura 2.2, otevřená otázka 4). */
export const LIMITS = { name: 200, title: 500, note: 20_000 };

export const PRIORITIES = /** @type {const} */ (['none', 'low', 'medium', 'high']);

/** UUID generované klientem (`crypto.randomUUID()`). */
export const idSchema = z.uuid();

/** Jednořádkový text: ořízne se, prázdný se neuloží (I6). */
const singleLine = (max) =>
  z
    .string()
    .trim()
    .min(1, 'Název je povinný')
    .max(max)
    .regex(/^[^\r\n]*$/, 'Název musí být na jeden řádek');

export const nameSchema = singleLine(LIMITS.name);
export const titleSchema = singleLine(LIMITS.title);
export const noteSchema = z.string().max(LIMITS.note);
export const prioritySchema = z.enum(PRIORITIES);
/** Datum bez času `YYYY-MM-DD` (skutečné datum), nebo `null`. */
export const dueSchema = z.iso.date().nullable();
/**
 * F2: místní dnešek zařízení, které příkaz zadalo. Chybí-li (starší klient), platí datum UTC
 * okamžiku zpracování.
 */
const todaySchema = z.iso.date().optional();

/**
 * Pozice mezi sourozenci:
 * - pole chybí → na konec,
 * - `null` → na začátek,
 * - id → hned za tohoto sourozence.
 */
const afterIdSchema = idSchema.nullable().optional();

/** N14: rozvržení projektu. Chybí-li u staršího projektu, platí `list`. */
export const PROJECT_VIEWS = /** @type {const} */ (['list', 'board']);

/** N15: kolik oddílů smí mít nový projekt (šablony jich mají 1–3). N22: platí i pro projekt podle existujícího. */
export const MAX_NEW_SECTIONS = 20;

/** N29: nejvíc úkolů v jedné kopii (podstrom); víc nemá jeden projekt (kvóta `tasksPerProject`). */
export const MAX_DUPLICATE_TASKS = 5_000;

/**
 * F4: nejvíc vybraných úkolů v jednom hromadném příkazu. Podstromy kořenů se počítají zvlášť
 * (jako u smazání jednoho úkolu), celý projekt má nejvýš `tasksPerProject` úkolů.
 */
export const MAX_BULK_TASKS = 500;

/** F4: vybrané úkoly hromadné akce (každý jednou). */
const bulkIdsSchema = z
  .array(idSchema)
  .min(1)
  .max(MAX_BULK_TASKS)
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate id');

/**
 * N15: oddíly nového projektu. Klienti z doby před N15 (i změny čekající offline ve frontě)
 * posílají jeden `sectionId` a volitelné `sectionName`; převedou se na jeden oddíl.
 */
const projectCreateSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object' || 'sections' in raw || !('sectionId' in raw)) return raw;
    const { sectionId, sectionName, ...rest } = /** @type {any} */ (raw);
    return { ...rest, sections: [{ id: sectionId, name: sectionName ?? DEFAULT_SECTION_NAME }] };
  },
  z
    .object({
      id: idSchema,
      name: nameSchema,
      // I1: aspoň jeden oddíl. Názvy jsou v jazyce uživatele (N8).
      sections: z
        .array(z.object({ id: idSchema, name: nameSchema }))
        .min(1)
        .max(MAX_NEW_SECTIONS),
      view: z.enum(PROJECT_VIEWS).default('list'),
      // N16: oddíl pro dokončené (jeden z `sections`), nebo žádný.
      doneSectionId: idSchema.nullable().default(null),
    })
    .refine((v) => new Set(v.sections.map((s) => s.id)).size === v.sections.length, {
      message: 'Duplicate section id',
      path: ['sections'],
    })
    .refine((v) => v.doneSectionId === null || v.sections.some((s) => s.id === v.doneSectionId), {
      message: 'doneSectionId must be one of sections',
      path: ['doneSectionId'],
    }),
);

export const inputSchemas = {
  'project.create': projectCreateSchema,
  'project.rename': z.object({ id: idSchema, name: nameSchema }),
  // N14: předvolba zobrazení (bez operace, jako `section.collapse`).
  'project.view': z.object({ id: idSchema, view: z.enum(PROJECT_VIEWS) }),
  // N16: oddíl pro dokončené úkoly; `null` = žádný.
  'project.doneSection': z.object({ id: idSchema, sectionId: idSchema.nullable() }),
  'project.move': z.object({ id: idSchema, afterId: afterIdSchema }),
  'project.archive': z.object({ id: idSchema }),
  'project.restore': z.object({ id: idSchema }),
  'project.delete': z.object({ id: idSchema }),
  'section.create': z.object({
    id: idSchema,
    projectId: idSchema,
    name: nameSchema,
    afterId: afterIdSchema,
  }),
  'section.rename': z.object({ id: idSchema, name: nameSchema }),
  'section.move': z.object({ id: idSchema, afterId: afterIdSchema }),
  'section.delete': z.object({ id: idSchema }),
  'section.collapse': z.object({ id: idSchema, collapsed: z.boolean() }),
  // N16: archivace oddílu (zmizí ze seznamu i nástěnky, data zůstanou jen pro čtení).
  'section.archive': z.object({ id: idSchema }),
  'section.restore': z.object({ id: idSchema }),
  'task.create': z.object({
    id: idSchema,
    sectionId: idSchema,
    parentId: idSchema.nullable().default(null),
    afterId: afterIdSchema,
    title: titleSchema,
    priority: prioritySchema.default('none'),
    due: dueSchema.default(null),
    note: noteSchema.default(''),
    // F2: pravidlo opakování; vyžaduje termín (I11).
    repeat: repeatInputSchema.default(null),
    // F3: štítky (normalizované, abecedně, nejvýš `LABEL_LIMITS.perTask`).
    labels: labelsSchema.default([]),
  }),
  'task.update': z
    .object({
      id: idSchema,
      title: titleSchema.optional(),
      priority: prioritySchema.optional(),
      due: dueSchema.optional(),
      note: noteSchema.optional(),
      repeat: repeatInputSchema.optional(),
      labels: labelsSchema.optional(),
    })
    .refine((v) => Object.keys(v).length > 1, 'Chybí pole ke změně'),
  // F2: `today` = místní datum dokončení v zařízení (další termín opakovaného úkolu).
  'task.complete': z.object({ id: idSchema, today: todaySchema }),
  'task.reopen': z.object({ id: idSchema }),
  'task.move': z.object({
    id: idSchema,
    sectionId: idSchema,
    parentId: idSchema.nullable().default(null),
    afterId: afterIdSchema,
    // F2: přesun opakovaného úkolu do oddílu pro dokončené splní výskyt (jako dokončení).
    today: todaySchema,
  }),
  'task.delete': z.object({ id: idSchema }),
  // F3: přejmenování (sloučení se stejnojmenným) a smazání štítku na všech úkolech účtu.
  'label.rename': z
    .object({ name: labelSchema, newName: labelSchema })
    .refine((v) => v.name !== v.newName, { message: 'Same name', path: ['newName'] }),
  'label.delete': z.object({ name: labelSchema }),
  /**
   * N29: kopie úkolu s podstromem. `ids` = nové id pro každý kopírovaný úkol (id originálu → id kopie);
   * sestavuje je klient (`duplicateInput`), aby optimistická změna a server vytvořily stejná id.
   */
  'task.duplicate': z
    .object({ id: idSchema, ids: z.record(idSchema, idSchema) })
    .refine((v) => v.ids[v.id] !== undefined, { message: 'Missing id of the copy', path: ['ids'] })
    .refine((v) => Object.keys(v.ids).length <= MAX_DUPLICATE_TASKS, {
      message: `At most ${MAX_DUPLICATE_TASKS} tasks can be duplicated`,
      path: ['ids'],
    })
    .refine(
      (v) => {
        const copies = Object.values(v.ids);
        return new Set([...copies, ...Object.keys(v.ids)]).size === copies.length * 2;
      },
      { message: 'Duplicate id', path: ['ids'] },
    ),
  // F4: hromadné akce nad vybranými úkoly jednoho projektu (jedna operace pro „Zpět“).
  'task.completeMany': z.object({ ids: bulkIdsSchema, today: todaySchema }),
  'task.updateMany': z
    .object({ ids: bulkIdsSchema, priority: prioritySchema.optional(), due: dueSchema.optional() })
    .refine((v) => v.priority !== undefined || v.due !== undefined, 'Chybí pole ke změně'),
  'task.moveMany': z.object({ ids: bulkIdsSchema, sectionId: idSchema, today: todaySchema }),
  'task.deleteMany': z.object({ ids: bulkIdsSchema }),
  // Vstup sestavuje server z před-obrazu operace v koši, ne uživatel.
  'trash.restore': z.object({
    deleted: z.object({
      projects: z.array(z.looseObject({ _id: z.string() })),
      sections: z.array(z.looseObject({ _id: z.string() })),
      tasks: z.array(z.looseObject({ _id: z.string() })),
    }),
  }),
};

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

export const loginSchema = z.object({
  // Nejdřív ořez a malá písmena, teprve potom kontrola formátu.
  email: emailSchema,
  password: z.string().min(1).max(200),
});

/**
 * N11: nové heslo. Jen délka, žádná pravidla o skladbě (NIST SP 800-63B):
 * dlouhá věta je bezpečnější než krátké „Heslo1!“.
 */
export const PASSWORD_MIN_LENGTH = 8;
const newPasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(200);

export const registerSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  code: z.string().max(200).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: newPasswordSchema,
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(200),
});
