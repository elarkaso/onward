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
    'projects.template.project': 'Podle existujícího projektu',
    'projects.template.projectHint':
      'Převezme oddíly, rozvržení a oddíl pro dokončené; úkoly se nekopírují',
    'projects.template.projectNone': 'Zatím není žádný projekt, podle kterého by šlo začít',
    'projects.source.label': 'Zdrojový projekt',
    'projects.source.loading': 'Načítání projektů…',
    'projects.source.loadFailed': 'Projekty se nepodařilo načíst, nelze vybrat zdroj.',
    'projects.source.summary': {
      one: 'Převezme se {count} oddíl',
      few: 'Převezmou se {count} oddíly',
      other: 'Převezme se {count} oddílů',
    },
    'projects.source.sectionsLabel': 'Oddíly nového projektu',
    'projects.source.done': 'pro dokončené',
    'projects.source.layout': 'Rozvržení: {view}',
    'projects.source.view.list': 'seznam',
    'projects.source.view.board': 'nástěnka',
    'projects.source.none': 'Projekt „{name}“ nemá žádný nearchivovaný oddíl, nemá co převzít.',
    'projects.source.tooMany':
      'Projekt „{name}“ má {count} nearchivovaných oddílů, nový projekt jich smí mít nejvýše {max}. Oddíly se neořezávají: nejdřív některé v projektu „{name}“ archivujte nebo smažte.',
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
    'projects.template.project': 'Based on an existing project',
    'projects.template.projectHint':
      'Takes over the sections, layout and done section; tasks are not copied',
    'projects.template.projectNone': 'There is no project to base this one on yet',
    'projects.source.label': 'Source project',
    'projects.source.loading': 'Loading projects…',
    'projects.source.loadFailed': 'Couldn’t load projects, so a source can’t be chosen.',
    'projects.source.summary': {
      one: 'Takes over {count} section',
      other: 'Takes over {count} sections',
    },
    'projects.source.sectionsLabel': 'Sections of the new project',
    'projects.source.done': 'done section',
    'projects.source.layout': 'Layout: {view}',
    'projects.source.view.list': 'list',
    'projects.source.view.board': 'board',
    'projects.source.none':
      'Project “{name}” has no unarchived section, so there is nothing to take over.',
    'projects.source.tooMany':
      'Project “{name}” has {count} unarchived sections, and a new project can have at most {max}. Sections are never cut off: archive or delete some in “{name}” first.',
  },
};
