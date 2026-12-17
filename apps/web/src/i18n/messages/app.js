/**
 * Kostra aplikace: načítání, nenalezeno, postranní panel, stav připojení a PWA.
 * Prefixy: `app.`, `sidebar.`, `offline.`, `pwa.`.
 */
export default {
  cs: {
    // ---------- kostra ----------
    'app.loading': 'Načítání…',
    'app.authError': 'Nepodařilo se načíst přihlášení. Zkontrolujte připojení a zkuste to znovu.',
    'app.retry': 'Zkusit znovu',
    'app.skipToContent': 'Přeskočit na obsah',
    'app.breadcrumb': 'Drobečková navigace',
    'app.projects': 'Projekty',
    'app.openNav': 'Otevřít navigaci',
    'app.notFound.title': 'Stránka neexistuje',
    'app.notFound.text': 'Odkaz je neplatný nebo položka už byla smazána.',
    'app.notFound.back': 'Zpět na všechny projekty',

    // ---------- postranní panel ----------
    'sidebar.navigation': 'Navigace',
    'sidebar.close': 'Zavřít navigaci',
    'sidebar.projectsNav': 'Projekty',
    'sidebar.allProjects': 'Všechny projekty',
    'sidebar.account': 'Účet',
    'sidebar.today': 'Dnes',
    'sidebar.todayCount': '{tasks} na dnes nebo po termínu',
    'sidebar.upcoming': 'Nadcházející',
    'sidebar.noDue': 'Bez termínu',
    'sidebar.labels': 'Štítky',
    'sidebar.search': 'Hledat',
    'sidebar.newProject': 'Nový projekt',
    'sidebar.moveProject': 'Přesunout projekt {name} (tažení nebo mezerník a šipky)',
    'sidebar.archive': 'Archiv',
    'sidebar.trash': 'Koš',
    'sidebar.appearance': 'Vzhled a zkratky',
    'sidebar.transfer': 'Import a export',
    'sidebar.logout': 'Odhlásit se',

    // ---------- stav připojení (N7) ----------
    'offline.idle': 'Jste offline. Můžete dál pracovat, změny se odešlou po připojení.',
    'offline.waiting': {
      one: 'Jste offline. {changes} čeká v tomto zařízení a odešle se po připojení.',
      few: 'Jste offline. {changes} čekají v tomto zařízení a odešlou se po připojení.',
      other: 'Jste offline. {changes} čeká v tomto zařízení a odešle se po připojení.',
    },
    'offline.unsaved':
      'Jste offline. Nepodařilo se uložit v tomto zařízení: {changes}. Po zavření stránky se neuložené změny ztratí.',
    'offline.server': {
      one: 'Server je nedostupný. {changes} se odešle, jakmile bude.',
      few: 'Server je nedostupný. {changes} se odešlou, jakmile bude.',
      other: 'Server je nedostupný. {changes} se odešle, jakmile bude.',
    },
    'offline.notCached':
      'Jste offline a tato data zatím nejsou uložená v zařízení. Zobrazí se po připojení.',

    // ---------- nová verze (PWA) ----------
    'pwa.updateReady': 'Je připravená nová verze Onwardu.',
    'pwa.reload': 'Načíst',
    'pwa.offlineReady': 'Onward teď funguje i bez připojení.',
  },

  en: {
    'app.loading': 'Loading…',
    'app.authError': 'Could not check your sign-in. Check your connection and try again.',
    'app.retry': 'Try again',
    'app.skipToContent': 'Skip to content',
    'app.breadcrumb': 'Breadcrumb',
    'app.projects': 'Projects',
    'app.openNav': 'Open navigation',
    'app.notFound.title': 'Page not found',
    'app.notFound.text': 'The link is invalid or the item has been deleted.',
    'app.notFound.back': 'Back to all projects',

    'sidebar.navigation': 'Navigation',
    'sidebar.close': 'Close navigation',
    'sidebar.projectsNav': 'Projects',
    'sidebar.allProjects': 'All projects',
    'sidebar.account': 'Account',
    'sidebar.today': 'Today',
    'sidebar.todayCount': '{tasks} due today or overdue',
    'sidebar.upcoming': 'Upcoming',
    'sidebar.noDue': 'No due date',
    'sidebar.labels': 'Labels',
    'sidebar.search': 'Search',
    'sidebar.newProject': 'New project',
    'sidebar.moveProject': 'Move project {name} (drag, or use space and arrow keys)',
    'sidebar.archive': 'Archive',
    'sidebar.trash': 'Trash',
    'sidebar.appearance': 'Appearance and shortcuts',
    'sidebar.transfer': 'Import and export',
    'sidebar.logout': 'Sign out',

    'offline.idle':
      'You are offline. You can keep working; changes will be sent when you reconnect.',
    'offline.waiting': {
      one: 'You are offline. {changes} is waiting on this device and will be sent when you reconnect.',
      other:
        'You are offline. {changes} are waiting on this device and will be sent when you reconnect.',
    },
    'offline.unsaved':
      'You are offline. Saving on this device failed: {changes}. Closing the page discards unsaved changes.',
    'offline.server': {
      one: 'The server is unreachable. {changes} will be sent as soon as it is back.',
      other: 'The server is unreachable. {changes} will be sent as soon as it is back.',
    },
    'offline.notCached':
      'You are offline and this data is not stored on this device yet. It will appear when you reconnect.',

    'pwa.updateReady': 'A new version of Onward is ready.',
    'pwa.reload': 'Reload',
    'pwa.offlineReady': 'Onward now works offline too.',
  },
};
