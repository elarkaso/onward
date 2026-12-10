import { DomainError } from '@onward/domain';

/**
 * F1: tarify účtu. Jediné místo, které určuje, co který tarif smí: kvóty na objem dat (TS6)
 * a placené funkce. API je vynucuje u každého zápisu i čtení placené funkce (`requireUser`
 * nastaví `request.plan`, `request.features` a `request.quotas`), web jen vysvětluje.
 *
 * Kvóty tarifu jsou strop *pod* kvótami instance (`QUOTA_*`, config.js): účet dostane menší
 * z obou hodnot. Tarif bez vlastní hodnoty (`paid`) má kvóty instance. Přechod na nižší tarif
 * nic nemaže: obsah nad limitem zůstane čitelný a jde mazat, jen nepůjde rozšiřovat
 * (`applyUsage` kontroluje jen pole, která rostou).
 *
 * Uložení v `users`: `plan` (`free` | `paid`), `planUntil` (konec placeného tarifu, `null` =
 * bez konce) a `trialUntil` (zkušební doba nového účtu). Platí, co je v databázi v okamžiku
 * požadavku; změna tarifu přes CLI tedy platí hned, živé spojení zavře nejbližší kontrola hubu.
 */

/** @typedef {'free' | 'paid'} PlanId */

export const PLAN_IDS = /** @type {const} */ (['free', 'paid']);

/** Zkušební doba nového účtu (registrace i CLI): tolik dní má funkce a kvóty `paid`. */
export const TRIAL_DAYS = 14;

const MEBIBYTE = 1024 * 1024;

/**
 * @type {Record<PlanId, {
 *   features: { liveSync: boolean, upcomingDays: number },
 *   quotas: Partial<typeof import('./db/usage.js').DEFAULT_QUOTAS>,
 * }>}
 * `liveSync` = živá synchronizace mezi zařízeními (SSE `GET /api/events`, N18),
 * `upcomingDays` = nejdelší rozsah „Nadcházejících“ (N23; API umí nejvýš 90).
 */
export const PLANS = {
  free: {
    features: { liveSync: false, upcomingDays: 14 },
    quotas: {
      projects: 5,
      sections: 100,
      tasks: 1_000,
      tasksPerProject: 300,
      noteBytes: 5 * MEBIBYTE,
      retainedBytes: 32 * MEBIBYTE,
      labels: 50,
    },
  },
  paid: {
    features: { liveSync: true, upcomingDays: 90 },
    quotas: {},
  },
};

/**
 * Tarif, který účet právě má. Placený tarif po `planUntil` a zkušební doba po `trialUntil`
 * končí samy. Účet bez pole `plan` (migrace ho všem doplní) má `free`.
 * @param {{ plan?: string, planUntil?: Date | null, trialUntil?: Date | null } | null | undefined} user
 * @param {Date} [now]
 * @returns {PlanId}
 */
export function effectivePlan(user, now = new Date()) {
  if (user?.plan === 'paid' && (!user.planUntil || user.planUntil > now)) return 'paid';
  if (user?.trialUntil && user.trialUntil > now) return 'paid';
  return 'free';
}

/**
 * Kvóty tarifu omezené kvótami instance. `plan` jde do chyby `QUOTA_EXCEEDED`, aby web
 * poznal limit tarifu.
 * @param {PlanId} plan
 * @param {typeof import('./db/usage.js').DEFAULT_QUOTAS} instance
 * @returns {import('./db/usage.js').Quotas}
 */
export function planQuotas(plan, instance) {
  const own = PLANS[plan].quotas;
  const quotas = { ...instance };
  for (const [field, limit] of Object.entries(own)) {
    quotas[field] = Math.min(limit, instance[field]);
  }
  return { ...quotas, plan };
}

/**
 * Popis tarifu pro klienta (`/api/auth/me`, `/api/auth/plan`).
 * @param {{ plan?: string, planUntil?: Date | null, trialUntil?: Date | null }} user
 * @param {Date} [now]
 */
export function planSummary(user, now = new Date()) {
  const id = effectivePlan(user, now);
  const paid = user.plan === 'paid' && id === 'paid';
  const trial = id === 'paid' && !paid;
  const until = paid ? (user.planUntil ?? null) : trial ? user.trialUntil : null;
  return {
    id,
    trial,
    until: until ? until.toISOString() : null,
    features: PLANS[id].features,
  };
}

/**
 * Tarif nového účtu: `free` se zkušební dobou `paid` na `TRIAL_DAYS` dní.
 * @param {Date} now
 */
export function newAccountPlan(now) {
  return {
    plan: /** @type {PlanId} */ ('free'),
    planUntil: null,
    trialUntil: new Date(now.getTime() + TRIAL_DAYS * 86_400_000),
  };
}

/**
 * Funkce patří jen placenému tarifu: 403 `PLAN_REQUIRED` s `issues[0].feature`
 * (a případně mezí tarifu účtu, např. `limit` dní „Nadcházejících“).
 * @param {'liveSync' | 'upcomingRange'} feature
 * @param {Record<string, unknown>} [details]
 */
export function planRequired(feature, details = {}) {
  return new DomainError('PLAN_REQUIRED', `feature ${feature} requires a paid plan`, [
    { feature, ...details },
  ]);
}
