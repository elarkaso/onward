// Spouští se jako blokující <script> v <head>, ještě před prvním vykreslením. Je to samostatný
// soubor (ne inline skript v index.html), aby CSP nemusela povolit 'unsafe-inline' (TS1).
// Vite ho nezpracovává (public/), proto bez importů. Shodu s resolveTheme() a resolveLocale()
// hlídá src/boot.test.js.
(function () {
  try {
    // N1: téma nastavit ještě před prvním vykreslením, jinak by tmavé téma „problesklo“ světlým.
    var saved = JSON.parse(localStorage.getItem('onward.theme') || '{}');
    var pref = (saved.state && saved.state.preference) || 'system';
    var dark =
      pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'onward-red-dark' : 'onward-red-light';
    // N8: jazyk dokumentu podle volby (čtečky obrazovky, dělení slov).
    var locale = JSON.parse(localStorage.getItem('onward.locale') || '{}');
    var lang = (locale.state && locale.state.preference) || 'system';
    if (lang !== 'cs' && lang !== 'en') {
      lang = Array.prototype.some.call(navigator.languages || [], function (l) {
        return l.toLowerCase().indexOf('cs') === 0;
      })
        ? 'cs'
        : 'en';
    }
    document.documentElement.lang = lang;
  } catch {
    // Poškozené nebo nedostupné úložiště: zůstane výchozí téma a jazyk z index.html.
  }
})();
