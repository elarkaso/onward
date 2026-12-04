import { z } from 'zod';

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
 * Pozice mezi sourozenci:
 * - pole chybí → na konec,
 * - `null` → na začátek,
 * - id → hned za tohoto sourozence.
 */
const afterIdSchema = idSchema.nullable().optional();

export const inputSchemas = {
  'project.create': z.object({
    id: idSchema,
    sectionId: idSchema,
    name: nameSchema,
    // Název výchozího oddílu v jazyce uživatele (N8); bez něj „Úkoly“.
    sectionName: nameSchema.optional(),
  }),
  'project.rename': z.object({ id: idSchema, name: nameSchema }),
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
  'task.create': z.object({
    id: idSchema,
    sectionId: idSchema,
    parentId: idSchema.nullable().default(null),
    afterId: afterIdSchema,
    title: titleSchema,
    priority: prioritySchema.default('none'),
    due: dueSchema.default(null),
    note: noteSchema.default(''),
  }),
  'task.update': z
    .object({
      id: idSchema,
      title: titleSchema.optional(),
      priority: prioritySchema.optional(),
      due: dueSchema.optional(),
      note: noteSchema.optional(),
    })
    .refine((v) => Object.keys(v).length > 1, 'Chybí pole ke změně'),
  'task.complete': z.object({ id: idSchema }),
  'task.reopen': z.object({ id: idSchema }),
  'task.move': z.object({
    id: idSchema,
    sectionId: idSchema,
    parentId: idSchema.nullable().default(null),
    afterId: afterIdSchema,
  }),
  'task.delete': z.object({ id: idSchema }),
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
