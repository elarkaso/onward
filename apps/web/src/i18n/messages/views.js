/** Pohledy Dnes a Nadcházející (N4), Bez termínu (N27), hledání (N5) a řádek úkolu v pohledech. */
export default {
  cs: {
    // ---------- společné ----------
    'views.loading': 'Načítání úkolů…',
    'views.loadFailed': 'Úkoly se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.',
    'views.retry': 'Zkusit znovu',
    'views.truncated': 'Zobrazeno prvních 500 úkolů. Ostatní najdete v projektech.',
    'views.derived':
      'Zobrazují se úkoly uložené v tomto zařízení ({date}), upravené pro dnešek. Po připojení se obnoví.',
    'views.offlineNotCached':
      'Bez připojení nejde změnit úkol z projektu „{project}“: projekt zatím není uložený v tomto zařízení. Otevřete ho po připojení.',

    // ---------- Dnes ----------
    'views.today.title': 'Dnes',
    'views.today.overdue': '{tasks} po termínu',
    'views.today.dueToday': '{tasks} na dnes',
    'views.today.emptyTitle': 'Na dnešek nic nečeká',
    'views.today.emptyText': 'Žádný otevřený úkol nemá termín dnes ani po termínu.',
    'views.today.groupOverdue': 'Po termínu',
    'views.today.groupToday': 'Dnes',

    // ---------- Nadcházející ----------
    'views.upcoming.title': 'Nadcházející',
    'views.upcoming.subtitle': '{tasks} v příštích {days} dnech',
    'views.upcoming.emptyTitle': 'Nic naplánovaného',
    'views.upcoming.emptyText': 'V příštích {days} dnech nemá žádný otevřený úkol termín.',
    'views.upcoming.range': 'Rozsah nadcházejících úkolů',
    'views.upcoming.rangeOption': '{days} dní',
    'views.upcoming.planNote':
      'Tarif Free ukazuje nejvýš {days} dní dopředu, delší rozsah patří placenému tarifu.',
    'views.upcoming.planLink': 'Tarif a limity účtu',

    // ---------- Bez termínu (N27) ----------
    'views.noDue.title': 'Bez termínu',
    'views.noDue.subtitle': '{tasks} bez termínu',
    'views.noDue.emptyTitle': 'Všechno má termín',
    'views.noDue.emptyText': 'Žádný otevřený úkol v aktivních projektech není bez termínu.',

    // ---------- Hledání ----------
    'views.search.title': 'Hledat',
    'views.search.label': 'Hledat v úkolech',
    'views.search.placeholder': 'Název nebo text poznámky…',
    'views.search.hint':
      'Hledá se v názvech a poznámkách všech projektů včetně archivu. Na diakritice nezáleží. Bez textu vypíše úkoly podle filtrů.',
    'views.search.offline': 'Hledání funguje jen online. Po připojení se výsledky načtou.',
    'views.search.failed': 'Hledání se nepodařilo. Zkuste to znovu.',
    'views.search.found': {
      one: 'Nalezen {count} úkol',
      few: 'Nalezeny {count} úkoly',
      other: 'Nalezeno {count} úkolů',
    },
    'views.search.capped': 'Zobrazeno {shown} nejlepších z {total} úkolů',
    'views.search.openOnly': 'Jen otevřené',
    'views.search.filters': 'Filtry hledání',
    'views.search.filterLabel': 'Štítek',
    'views.search.filterPriority': 'Priorita',
    'views.search.filterDue': 'Termín',
    'views.search.anyLabel': 'Jakýkoli štítek',
    'views.search.anyPriority': 'Jakákoli priorita',
    'views.search.anyDue': 'Jakýkoli termín',
    'views.search.due.overdue': 'Po termínu',
    'views.search.due.today': 'Dnes',
    'views.search.due.week': 'Příštích 7 dní',
    'views.search.due.none': 'Bez termínu',
    'views.search.results': 'Úkoly',
    'views.search.emptyTitle': 'Nic nenalezeno',
    'views.search.emptyText':
      'Zkuste jiné nebo kratší slovo, třeba jen začátek („dlaž“ najde i „dlažbu“).',
    'views.search.emptyFiltered':
      'Žádný úkol neodpovídá zadaným filtrům. Zkuste některý z nich zrušit nebo změnit.',

    // ---------- Štítek (F3) ----------
    'views.label.title': 'Štítek: {name}',
    'views.label.subtitle': '{tasks} napříč projekty',
    'views.label.emptyTitle': 'Žádný otevřený úkol',
    'views.label.emptyText':
      'Štítek „{name}“ nemá žádný otevřený úkol v aktivních projektech. Hotové úkoly najdete v hledání s filtrem štítku.',

    // ---------- změna termínu z přehledu (N20) ----------
    'views.due.menu': 'Změnit termín: {title}',
    'views.due.today': 'Dnes',
    'views.due.tomorrow': 'Zítra',
    'views.due.week': 'Za týden',
    'views.due.none': 'Bez termínu',
    'views.due.changed': 'Termín změněn: {date}',
    'views.due.removed': 'Termín odebrán',

    // ---------- řádek úkolu ----------
    'views.row.location': 'Umístění:',
    'views.row.archived': 'v archivu',
    'views.row.fromNote': 'Z poznámky:',
  },

  en: {
    // ---------- shared ----------
    'views.loading': 'Loading tasks…',
    'views.loadFailed': 'Couldn’t load tasks. Check your connection and try again.',
    'views.retry': 'Try again',
    'views.truncated': 'Showing the first 500 tasks. Find the rest in your projects.',
    'views.derived':
      'Showing tasks saved on this device ({date}), adjusted for today. They refresh once you’re back online.',
    'views.offlineNotCached':
      'Can’t change a task from “{project}” offline: the project isn’t saved on this device yet. Open it once while online.',

    // ---------- Today ----------
    'views.today.title': 'Today',
    'views.today.overdue': '{tasks} overdue',
    'views.today.dueToday': '{tasks} due today',
    'views.today.emptyTitle': 'Nothing due today',
    'views.today.emptyText': 'No open task is due today or overdue.',
    'views.today.groupOverdue': 'Overdue',
    'views.today.groupToday': 'Today',

    // ---------- Upcoming ----------
    'views.upcoming.title': 'Upcoming',
    'views.upcoming.subtitle': '{tasks} in the next {days} days',
    'views.upcoming.emptyTitle': 'Nothing scheduled',
    'views.upcoming.emptyText': 'No open task is due in the next {days} days.',
    'views.upcoming.range': 'Upcoming range',
    'views.upcoming.rangeOption': '{days} days',
    'views.upcoming.planNote':
      'The Free plan shows at most {days} days ahead; a longer range is part of the paid plan.',
    'views.upcoming.planLink': 'Account plan and limits',

    // ---------- No due date (N27) ----------
    'views.noDue.title': 'No due date',
    'views.noDue.subtitle': '{tasks} without a due date',
    'views.noDue.emptyTitle': 'Everything has a due date',
    'views.noDue.emptyText': 'No open task in your active projects is without a due date.',

    // ---------- Search ----------
    'views.search.title': 'Search',
    'views.search.label': 'Search tasks',
    'views.search.placeholder': 'Title or note text…',
    'views.search.hint':
      'Searches titles and notes in all projects, including the archive. Accents are ignored. Without text it lists tasks by the filters.',
    'views.search.offline': 'Search works only online. Results load once you reconnect.',
    'views.search.failed': 'Search failed. Try again.',
    'views.search.found': {
      one: 'Found {count} task',
      other: 'Found {count} tasks',
    },
    'views.search.capped': 'Showing the top {shown} of {total} tasks',
    'views.search.openOnly': 'Open only',
    'views.search.filters': 'Search filters',
    'views.search.filterLabel': 'Label',
    'views.search.filterPriority': 'Priority',
    'views.search.filterDue': 'Due date',
    'views.search.anyLabel': 'Any label',
    'views.search.anyPriority': 'Any priority',
    'views.search.anyDue': 'Any due date',
    'views.search.due.overdue': 'Overdue',
    'views.search.due.today': 'Today',
    'views.search.due.week': 'Next 7 days',
    'views.search.due.none': 'No due date',
    'views.search.results': 'Tasks',
    'views.search.emptyTitle': 'Nothing found',
    'views.search.emptyText':
      'Try a different or shorter word, or just the beginning of one (“pave” also finds “pavement”).',
    'views.search.emptyFiltered':
      'No task matches the filters. Try removing or changing one of them.',

    // ---------- Label (F3) ----------
    'views.label.title': 'Label: {name}',
    'views.label.subtitle': '{tasks} across projects',
    'views.label.emptyTitle': 'No open tasks',
    'views.label.emptyText':
      'The label “{name}” has no open task in your active projects. Find completed tasks in search with the label filter.',

    // ---------- changing the due date from a view (N20) ----------
    'views.due.menu': 'Change due date: {title}',
    'views.due.today': 'Today',
    'views.due.tomorrow': 'Tomorrow',
    'views.due.week': 'In a week',
    'views.due.none': 'No due date',
    'views.due.changed': 'Due date changed: {date}',
    'views.due.removed': 'Due date removed',

    // ---------- task row ----------
    'views.row.location': 'Location:',
    'views.row.archived': 'archived',
    'views.row.fromNote': 'From the note:',
  },
};
