/** Koš (N6). */
export default {
  cs: {
    'trash.title': 'Koš',
    'trash.subtitle': '{items} · smazané zůstávají {days} dní',
    'trash.emptyAll': 'Vysypat koš',
    'trash.loading': 'Načítání koše…',
    'trash.loadFailed': 'Koš se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.',
    'trash.retry': 'Zkusit znovu',
    'trash.emptyTitle': 'Koš je prázdný',
    'trash.emptyText':
      'Smazané úkoly, oddíly a projekty tu zůstanou {days} dní a půjde je obnovit.',

    // ---------- položka ----------
    'trash.kind.task': 'Úkol',
    'trash.kind.tasks': 'Úkoly',
    'trash.manyTitle': {
      one: '{title} a {count} další úkol',
      few: '{title} a {count} další úkoly',
      other: '{title} a {count} dalších úkolů',
    },
    'trash.kind.section': 'Oddíl',
    'trash.kind.project': 'Projekt',
    'trash.projectDeleted': 'projekt je smazaný',
    'trash.when': 'Smazáno {when} · {expires}',
    'trash.deletedToday': 'dnes {time}',
    'trash.deletedYesterday': 'včera {time}',
    'trash.expiresSoon': 'trvale se smaže do zítřka',
    'trash.expiresIn': {
      one: 'trvale se smaže za {count} den',
      few: 'trvale se smaže za {count} dny',
      other: 'trvale se smaže za {count} dní',
    },
    'trash.restore': 'Obnovit',
    'trash.restoreLabel': 'Obnovit: {title}',
    'trash.purge': 'Smazat trvale',
    'trash.purgeLabel': 'Smazat trvale: {title}',

    // ---------- toasty ----------
    'trash.toast.restored': 'Obnoveno: {title}',
    'trash.toast.emptied': 'Koš je prázdný',
    'trash.toast.purged': 'Trvale smazáno',

    // ---------- potvrzení ----------
    'trash.confirm.titleAll': 'Vysypat koš?',
    'trash.confirm.titleOne': 'Smazat trvale „{title}“?',
    'trash.confirm.bodyAll': {
      one: 'Trvale se smaže {count} položka.',
      few: 'Trvale se smaže {count} položky.',
      other: 'Trvale se smaže {count} položek.',
    },
    'trash.confirm.bodyOne': 'Položka se trvale smaže.',
    'trash.confirm.irreversible': 'Tuto akci už nejde vrátit.',
    'trash.confirm.cancel': 'Zrušit',
  },

  en: {
    'trash.title': 'Trash',
    'trash.subtitle': '{items} · deleted items are kept for {days} days',
    'trash.emptyAll': 'Empty trash',
    'trash.loading': 'Loading trash…',
    'trash.loadFailed': 'Couldn’t load the trash. Check your connection and try again.',
    'trash.retry': 'Try again',
    'trash.emptyTitle': 'The trash is empty',
    'trash.emptyText':
      'Deleted tasks, sections, and projects stay here for {days} days and can be restored.',

    // ---------- item ----------
    'trash.kind.task': 'Task',
    'trash.kind.tasks': 'Tasks',
    'trash.manyTitle': {
      one: '{title} and {count} more task',
      other: '{title} and {count} more tasks',
    },
    'trash.kind.section': 'Section',
    'trash.kind.project': 'Project',
    'trash.projectDeleted': 'project is deleted',
    'trash.when': 'Deleted {when} · {expires}',
    'trash.deletedToday': 'today {time}',
    'trash.deletedYesterday': 'yesterday {time}',
    'trash.expiresSoon': 'gone for good by tomorrow',
    'trash.expiresIn': {
      one: 'gone for good in {count} day',
      other: 'gone for good in {count} days',
    },
    'trash.restore': 'Restore',
    'trash.restoreLabel': 'Restore: {title}',
    'trash.purge': 'Delete permanently',
    'trash.purgeLabel': 'Delete permanently: {title}',

    // ---------- toasts ----------
    'trash.toast.restored': 'Restored: {title}',
    'trash.toast.emptied': 'Trash emptied',
    'trash.toast.purged': 'Deleted permanently',

    // ---------- confirmation ----------
    'trash.confirm.titleAll': 'Empty the trash?',
    'trash.confirm.titleOne': 'Delete “{title}” permanently?',
    'trash.confirm.bodyAll': {
      one: '{count} item will be deleted permanently.',
      other: '{count} items will be deleted permanently.',
    },
    'trash.confirm.bodyOne': 'The item will be deleted permanently.',
    'trash.confirm.irreversible': 'This can’t be undone.',
    'trash.confirm.cancel': 'Cancel',
  },
};
