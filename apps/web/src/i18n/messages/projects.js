/** Projekty (S1), karta projektu, archiv (S4) a dialog nového projektu (D1). */
export default {
  cs: {
    // ---------- S1 · Projekty ----------
    'projects.page.title': 'Projekty',
    'projects.page.subtitle': '{projects} · {tasks}',
    'projects.page.loading': 'Načítání projektů…',
    'projects.page.loadFailed':
      'Projekty se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.',
    'projects.page.retry': 'Zkusit znovu',
    'projects.page.emptyTitle': 'Zatím žádný projekt',
    'projects.page.emptyHint': 'nebo stiskněte P',
    'projects.page.emptyAction': 'Vytvořit první projekt',
    'projects.page.emptyText':
      'Projekt sdruží související úkoly. Začněte třeba „Osobní“ nebo „Práce“.',
    'projects.new': 'Nový projekt',
    'projects.mobile.overdue': '{count} po termínu',
    'projects.mobile.dueToday': '{count} dnes',

    // ---------- karta projektu ----------
    'projects.card.overdue': '{count} po termínu',
    'projects.card.dueToday': 'Dnes {count}',
    'projects.card.done': '{done} z {total} hotovo',
    'projects.card.progress': 'Průběh projektu {name}',

    // ---------- S4 · Archiv ----------
    'projects.archive.title': 'Archiv',
    'projects.archive.count': {
      one: '{count} archivovaný projekt',
      few: '{count} archivované projekty',
      other: '{count} archivovaných projektů',
    },
    'projects.archive.loading': 'Načítání archivu…',
    'projects.archive.emptyTitle': 'Archiv je prázdný',
    'projects.archive.emptyText':
      'Archivované projekty se objeví tady. Zůstanou jen pro čtení a můžete je kdykoli obnovit.',
    'projects.archive.restore': 'Obnovit',
    'projects.archive.restoreLabel': 'Obnovit projekt {name}',
    'projects.archive.delete': 'Smazat',
    'projects.archive.deleteLabel': 'Smazat projekt {name}',
    'projects.archive.restored': 'Projekt obnoven',
    'projects.archive.deleted': 'Projekt smazán',

    // ---------- D1 · Nový projekt ----------
    'projects.dialog.title': 'Nový projekt',
    'projects.dialog.label': 'Název projektu',
    'projects.dialog.submit': 'Vytvořit projekt',
    'projects.template.label': 'Oddíly',
    'projects.template.empty': 'Prázdný',
    'projects.template.emptyHint': 'Jeden oddíl Úkoly, seznam',
    'projects.template.kanban': 'Kanban',
    'projects.template.kanbanHint':
      'Backlog · Tento týden · Hotovo, nástěnka; dokončené se přesunou do Hotovo',
  },

  en: {
    // ---------- S1 · Projects ----------
    'projects.page.title': 'Projects',
    'projects.page.subtitle': '{projects} · {tasks}',
    'projects.page.loading': 'Loading projects…',
    'projects.page.loadFailed': 'Couldn’t load projects. Check your connection and try again.',
    'projects.page.retry': 'Try again',
    'projects.page.emptyTitle': 'No projects yet',
    'projects.page.emptyHint': 'or press P',
    'projects.page.emptyAction': 'Create your first project',
    'projects.page.emptyText':
      'A project groups related tasks. Start with something like “Personal” or “Work”.',
    'projects.new': 'New project',
    'projects.mobile.overdue': '{count} overdue',
    'projects.mobile.dueToday': '{count} today',

    // ---------- project card ----------
    'projects.card.overdue': '{count} overdue',
    'projects.card.dueToday': 'Today {count}',
    'projects.card.done': '{done} of {total} done',
    'projects.card.progress': 'Progress of project {name}',

    // ---------- S4 · Archive ----------
    'projects.archive.title': 'Archive',
    'projects.archive.count': {
      one: '{count} archived project',
      other: '{count} archived projects',
    },
    'projects.archive.loading': 'Loading archive…',
    'projects.archive.emptyTitle': 'The archive is empty',
    'projects.archive.emptyText':
      'Archived projects show up here. They stay read-only and you can restore them any time.',
    'projects.archive.restore': 'Restore',
    'projects.archive.restoreLabel': 'Restore project {name}',
    'projects.archive.delete': 'Delete',
    'projects.archive.deleteLabel': 'Delete project {name}',
    'projects.archive.restored': 'Project restored',
    'projects.archive.deleted': 'Project deleted',

    // ---------- D1 · New project ----------
    'projects.dialog.title': 'New project',
    'projects.dialog.label': 'Project name',
    'projects.dialog.submit': 'Create project',
    'projects.template.label': 'Sections',
    'projects.template.empty': 'Empty',
    'projects.template.emptyHint': 'One section Tasks, list',
    'projects.template.kanban': 'Kanban',
    'projects.template.kanbanHint':
      'Backlog · This week · Done, board; completed tasks move to Done',
  },
};
