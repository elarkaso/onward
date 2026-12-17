import { usePlan } from '../../api/queries.js';
import { formatDate } from '../../i18n/dates.js';
import { useLocale, useT } from '../../i18n/index.js';
import styles from './AccountPage.module.css';

/** Kvóty v pořadí na stránce; `bytes` = velikost (MB), ostatní počty. */
const ROWS = [
  { field: 'projects' },
  { field: 'sections' },
  { field: 'tasks' },
  { field: 'labels' },
  { field: 'noteBytes', bytes: true },
  { field: 'retainedBytes', bytes: true },
];
const MEBIBYTE = 1024 * 1024;

/**
 * F1: tarif účtu, co obsahuje a kolik z limitů účet čerpá. Placený tarif zatím nastavuje
 * správce serveru (CLI), proto tu není tlačítko na změnu.
 */
export function Plan() {
  const t = useT();
  const locale = useLocale();
  const { plan, query } = usePlan({ refresh: true });
  if (!plan) return null;
  const date = plan.until ? formatDate(plan.until, locale) : null;
  const name = plan.trial
    ? t('account.plan.trial', { date })
    : plan.id === 'paid'
      ? date
        ? t('account.plan.paidUntil', { date })
        : t('account.plan.paid')
      : t('account.plan.free');
  const text =
    plan.id === 'free'
      ? t('account.plan.freeText')
      : date
        ? t('account.plan.endText', { date })
        : null;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const amount = (value, bytes) =>
    bytes
      ? t('account.plan.megabytes', { value: number.format(value / MEBIBYTE) })
      : number.format(value);

  return (
    <section className={styles.card} aria-labelledby="account-plan">
      <h2 id="account-plan" className={styles.heading}>
        {t('account.plan.title')}
      </h2>
      <p className={styles.planName}>{name}</p>
      {text ? <p className={styles.text}>{text}</p> : null}
      <p className={styles.text}>
        {plan.features.liveSync ? t('account.plan.liveSync') : t('account.plan.noLiveSync')}{' '}
        {t('account.plan.upcoming', { days: plan.features.upcomingDays })}
      </p>
      {query.data ? (
        <>
          <h3 className={styles.subheading}>{t('account.plan.usage')}</h3>
          <dl className={styles.usage}>
            {ROWS.map(({ field, bytes }) => {
              const used = query.data.usage[field];
              const limit = query.data.quotas[field];
              return (
                <div key={field} className={styles.usageRow}>
                  <dt>{t(`account.plan.quota.${field}`)}</dt>
                  <dd>
                    {t('account.plan.of', {
                      used: amount(used, bytes),
                      limit: amount(limit, bytes),
                    })}
                    {used > limit ? ` · ${t('account.plan.over')}` : null}
                  </dd>
                </div>
              );
            })}
          </dl>
          <p className={styles.text}>
            {t('account.plan.tasksPerProject', {
              limit: number.format(query.data.quotas.tasksPerProject),
            })}{' '}
            {t('account.plan.downgrade')}
          </p>
        </>
      ) : query.isError ? (
        <p className={styles.text} role="alert">
          {t('account.plan.loadFailed')}
        </p>
      ) : null}
    </section>
  );
}
