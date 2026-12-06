/**
 * Registr katalogů: všechny soubory v této složce (kromě index.js) se sloučí podle jazyka.
 * Nový jmenný prostor = nový soubor `<oblast>.js` s `export default { cs: {…}, en: {…} }`.
 * Klíče začínají názvem oblasti (`sidebar.…`, `project.…`), aby se soubory nepřekrývaly.
 */
/** @typedef {string | Record<string, string>} Message text, nebo tvary podle množného čísla */

const modules =
  /** @type {Record<string, { cs: Record<string, Message>, en: Record<string, Message> }>} */ (
    import.meta.glob(['./*.js', '!./index.js'], { eager: true, import: 'default' })
  );

export const messages = { cs: {}, en: {} };
for (const catalog of Object.values(modules)) {
  Object.assign(messages.cs, catalog.cs);
  Object.assign(messages.en, catalog.en);
}
