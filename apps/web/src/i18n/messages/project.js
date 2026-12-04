/** Obrazovka projektu (S2): seznam oddílů a úkolů, řádek úkolu, přidávání, tažení, menu. */
export default {
  cs: {
    // ---------- načítání a chyby ----------
    'project.loading': 'Načítání projektu…',
    'project.loadError': 'Projekt se nepodařilo načíst. Zkontrolujte připojení a obnovte stránku.',

    // ---------- toasty ----------
    'project.toast.taskDeleted': 'Úkol smazán',
    'project.toast.sectionDeleted': 'Oddíl smazán',
    'project.toast.restored': 'Projekt obnoven',
    'project.toast.archived': 'Projekt archivován',
    'project.toast.deleted': 'Projekt smazán',

    // ---------- společné ovládací prvky ----------
    'project.addTask': 'Přidat úkol',
    'project.addSection': 'Přidat oddíl',
    'project.taskTitle': 'Název úkolu',
    'project.section': 'Oddíl',
    'project.done': 'Hotovo',
    'project.save': 'Uložit',
    'project.moreActions': 'Další akce',

    // ---------- menu (řádek úkolu, projekt, oddíl) ----------
    'project.menu.indent': 'Zanořit',
    'project.menu.outdent': 'Vynořit',
    'project.menu.move': 'Přesunout do…',
    'project.menu.delete': 'Smazat',
    'project.menu.deleteEllipsis': 'Smazat…',
    'project.menu.rename': 'Přejmenovat',
    'project.menu.archive': 'Archivovat',
    'project.menu.restore': 'Obnovit z archivu',
    'project.menu.exportCsv': 'Exportovat do CSV',
    'project.menu.keys': 'Vzhled a klávesové zkratky',
    'project.menu.moveUp': 'Posunout nahoru',
    'project.menu.moveDown': 'Posunout dolů',
    'project.menu.deleteSection': 'Smazat oddíl',
    'project.menu.lastSection': 'Projekt musí mít aspoň jeden oddíl.',
    'project.rowActions': 'Akce úkolu {title}',
    'project.rowActionsGeneric': 'Akce úkolu',

    // ---------- hlavička projektu ----------
    'project.archivedBadge': 'Archivováno · jen pro čtení',
    'project.restoreButton': 'Obnovit',
    'project.sectionButton': 'Oddíl',
    'project.actions': 'Akce projektu',

    // ---------- prázdný projekt ----------
    'project.empty.title': 'Projekt je zatím prázdný',
    'project.empty.hint': 'nebo stiskněte N',
    'project.empty.body': 'Přidejte první úkol do oddílu a pak ho rozdělte na pod-úkoly.',

    // ---------- dialogy ----------
    'project.renameSection': 'Přejmenovat oddíl',
    'project.sectionName': 'Název oddílu',
    'project.renameProject': 'Přejmenovat projekt',
    'project.projectName': 'Název projektu',
    'project.newSectionName': 'Název nového oddílu',

    // ---------- oddíl ----------
    'project.section.expand': 'Rozbalit oddíl {name}',
    'project.section.collapse': 'Sbalit oddíl {name}',
    'project.section.newTask': 'Nový úkol v oddílu {name}',
    'project.section.actions': 'Akce oddílu {name}',
    'project.section.newTaskName': 'Název nového úkolu v oddílu {name}',
    'project.section.subtaskOf': 'Pod-úkol v: {title}',
    'project.section.empty': 'Oddíl je zatím prázdný',
    'project.section.emptyHint': 'Přidejte úkol nebo sem přetáhněte jiný.',
    'project.section.allDone': 'Všechny úkoly v oddílu jsou hotové.',
    'project.section.doneToggle': 'Dokončené ({count})',
    'project.section.doneTasks': 'Dokončené úkoly v oddílu {name}',

    // ---------- řádek přidání ----------
    'project.addRow.save': 'uložit',
    'project.addRow.close': 'zavřít',

    // ---------- řádek úkolu ----------
    'project.row.priority': 'Priorita {priority}',
    'project.row.subtasksDone': 'pod-úkolů hotovo',
    'project.row.subtasksAllDone': 'pod-úkolů hotovo, všechny',
    'project.row.hasNote': 'má poznámku',
    'project.row.openSubtask': 'Otevřít detail pod-úkolu: {title}',

    // ---------- tažení (čtečky obrazovky) ----------
    'project.dnd.instructions':
      'Úkol přesunete tažením (posun doprava zanoří, doleva vynoří) nebo klávesou Alt a šipkami; zanořit jde i Ctrl+] a Ctrl+[.',
    'project.dnd.roleDescription': 'přetahovatelná položka',
    'project.dnd.start': 'Zvednuto: {name}.',
    'project.dnd.over': 'Přesouvané: {name}, nad: {over}.',
    'project.dnd.end': 'Upuštěno: {name}.',
    'project.dnd.cancel': 'Přesun zrušen: {name}.',
  },
  en: {
    'project.loading': 'Loading project…',
    'project.loadError': "Couldn't load the project. Check your connection and refresh the page.",

    'project.toast.taskDeleted': 'Task deleted',
    'project.toast.sectionDeleted': 'Section deleted',
    'project.toast.restored': 'Project restored',
    'project.toast.archived': 'Project archived',
    'project.toast.deleted': 'Project deleted',

    'project.addTask': 'Add task',
    'project.addSection': 'Add section',
    'project.taskTitle': 'Task title',
    'project.section': 'Section',
    'project.done': 'Done',
    'project.save': 'Save',
    'project.moreActions': 'More actions',

    'project.menu.indent': 'Indent',
    'project.menu.outdent': 'Outdent',
    'project.menu.move': 'Move to…',
    'project.menu.delete': 'Delete',
    'project.menu.deleteEllipsis': 'Delete…',
    'project.menu.rename': 'Rename',
    'project.menu.archive': 'Archive',
    'project.menu.restore': 'Restore from archive',
    'project.menu.exportCsv': 'Export to CSV',
    'project.menu.keys': 'Appearance and keyboard shortcuts',
    'project.menu.moveUp': 'Move up',
    'project.menu.moveDown': 'Move down',
    'project.menu.deleteSection': 'Delete section',
    'project.menu.lastSection': 'A project needs at least one section.',
    'project.rowActions': 'Actions for task {title}',
    'project.rowActionsGeneric': 'Task actions',

    'project.archivedBadge': 'Archived · read-only',
    'project.restoreButton': 'Restore',
    'project.sectionButton': 'Section',
    'project.actions': 'Project actions',

    'project.empty.title': 'This project is empty',
    'project.empty.hint': 'or press N',
    'project.empty.body': 'Add your first task to a section, then split it into subtasks.',

    'project.renameSection': 'Rename section',
    'project.sectionName': 'Section name',
    'project.renameProject': 'Rename project',
    'project.projectName': 'Project name',
    'project.newSectionName': 'New section name',

    'project.section.expand': 'Expand section {name}',
    'project.section.collapse': 'Collapse section {name}',
    'project.section.newTask': 'New task in section {name}',
    'project.section.actions': 'Actions for section {name}',
    'project.section.newTaskName': 'New task name in section {name}',
    'project.section.subtaskOf': 'Subtask of: {title}',
    'project.section.empty': 'This section is empty',
    'project.section.emptyHint': 'Add a task or drag one here.',
    'project.section.allDone': 'All tasks in this section are done.',
    'project.section.doneToggle': 'Completed ({count})',
    'project.section.doneTasks': 'Completed tasks in section {name}',

    'project.addRow.save': 'save',
    'project.addRow.close': 'close',

    'project.row.priority': 'Priority: {priority}',
    'project.row.subtasksDone': 'subtasks done',
    'project.row.subtasksAllDone': 'subtasks done, all complete',
    'project.row.hasNote': 'has a note',
    'project.row.openSubtask': 'Open subtask details: {title}',

    'project.dnd.instructions':
      'Drag the task (moving right nests it, moving left un-nests it), or hold Alt and use the arrow keys; Ctrl+] and Ctrl+[ also nest and un-nest.',
    'project.dnd.roleDescription': 'draggable item',
    'project.dnd.start': 'Picked up {name}.',
    'project.dnd.over': 'Moving {name} over {over}.',
    'project.dnd.end': 'Dropped {name}.',
    'project.dnd.cancel': 'Move canceled: {name}.',
  },
};
