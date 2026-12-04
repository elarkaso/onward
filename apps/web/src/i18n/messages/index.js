/**
 * Registr katalogů: všechny soubory v této složce (kromě index.js) se sloučí podle jazyka.
 * Nový jmenný prostor = nový soubor `<oblast>.js` s `export default { cs: {…}, en: {…} }`.
 * Klíče začínají názvem oblasti (`sidebar.…`, `project.…`), aby se soubory nepřekrývaly.
 */
const modules = import.meta.glob(['./*.js', '!./index.js'], { eager: true, import: 'default' });

export const messages = { cs: {}, en: {} };
for (const catalog of Object.values(modules)) {
  Object.assign(messages.cs, catalog.cs);
  Object.assign(messages.en, catalog.en);
}
