/** Import a export (D5, N2). */
export default {
  cs: {
    'transfer.title': 'Import a export',
    'transfer.counts': '{projects}, {sections} a {tasks}',

    'transfer.export.heading': 'Export',
    'transfer.export.text':
      'Záloha všech projektů včetně archivu, oddílů a úkolů (.jsonl). Jeden projekt do CSV (pro jiné aplikace) exportujete z nabídky projektu.',
    'transfer.export.button': 'Stáhnout zálohu (JSONL)',

    'transfer.import.heading': 'Import',
    'transfer.import.text':
      'Záloha z Onwardu (.jsonl nebo .json) nebo projekt z jiné aplikace (.csv, např. export z Todoistu). Import vždy založí nové projekty, stávající data nezmění.',
    'transfer.import.file': 'Soubor k importu',
    'transfer.import.projectName': 'Název nového projektu',
    'transfer.import.summary': 'Naimportuje se {counts}.',
    'transfer.import.backupReady':
      'Záloha vybrána. Po importu se zobrazí počet obnovených položek.',
    'transfer.import.warnings': 'Upozornění ({count}):',
    'transfer.import.moreWarnings': '… a {count} dalších',
    'transfer.import.done': 'Importováno: {counts}',

    'transfer.close': 'Zavřít',
    'transfer.importing': 'Importuji…',
    'transfer.importAction': 'Importovat',
  },

  en: {
    'transfer.title': 'Import and export',
    'transfer.counts': '{projects}, {sections}, and {tasks}',

    'transfer.export.heading': 'Export',
    'transfer.export.text':
      'A backup of all projects, including the archive, sections, and tasks (.jsonl). Export a single project to CSV (for other apps) from the project menu.',
    'transfer.export.button': 'Download backup (JSONL)',

    'transfer.import.heading': 'Import',
    'transfer.import.text':
      'A backup from Onward (.jsonl or .json) or a project from another app (.csv, e.g. a Todoist export). Import always creates new projects and never changes your existing data.',
    'transfer.import.file': 'File to import',
    'transfer.import.projectName': 'New project name',
    'transfer.import.summary': 'This will import {counts}.',
    'transfer.import.backupReady':
      'Backup selected. The number of restored items is shown after import.',
    'transfer.import.warnings': 'Warnings ({count}):',
    'transfer.import.moreWarnings': '… and {count} more',
    'transfer.import.done': 'Imported: {counts}',

    'transfer.close': 'Close',
    'transfer.importing': 'Importing…',
    'transfer.importAction': 'Import',
  },
};
