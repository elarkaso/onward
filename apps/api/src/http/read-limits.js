/**
 * TS47: limity drahých čtení jednoho přihlášeného uživatele (`app.userLimit`), nad rámec
 * obecného limitu `USER_RATE_LIMIT`. Načtení projektu serializuje všechny jeho úkoly i s poznámkami
 * (při kvótě 5 000 úkolů a 50 MB poznámek), CSV je totéž plus převod do textu.
 * Hledání má vlastní limit v `routes/views.js`.
 *
 * Rozpočet: plný projekt při kvótě trvá kolem 350 ms (změřeno, `npm run bench:reads`), z toho
 * smyčku událostí drží zhruba 35 ms naráz. 60 načtení za minutu je nejvýš ~21 s práce za minutu
 * (v nejhorším případě, tj. projekt na kvótě), zatímco běžné obnovení (`staleTime` 10 s na projekt,
 * obnova po události) se vejde do jednotek za minutu.
 */
export const PROJECT_READ_LIMIT = { name: 'project_read', max: 60, windowMs: 60_000 };
export const CSV_EXPORT_LIMIT = { name: 'csv_export', max: 10, windowMs: 60_000 };
