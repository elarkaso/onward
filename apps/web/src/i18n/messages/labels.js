/** F3: štítky úkolů (chip, editor v detailu, stránka Štítky, přejmenování a smazání). */
export default {
  cs: {
    // Chip a editor v detailu úkolu.
    'labels.chip': 'štítek',
    'labels.title': 'Štítky',
    'labels.none': 'Žádné',
    'labels.add': 'Přidat štítek',
    'labels.addPlaceholder': 'Přidat štítek…',
    'labels.remove': 'Odebrat štítek {name}',
    'labels.full': 'Úkol může mít nejvýš {max} štítků. Nejdřív některý odeberte.',
    'labels.error.invalid':
      'Štítek je jedno slovo z písmen, číslic, _ a -, nejvýš {max} znaků. Odstraňte mezery a ostatní znaky.',
    'labels.error.limit': 'Úkol může mít nejvýš {max} štítků. Nejdřív některý odeberte.',

    // Stránka Štítky.
    'labels.page.title': 'Štítky',
    'labels.page.subtitle': '{labels} na úkolech',
    'labels.loading': 'Načítání štítků…',
    'labels.loadFailed': 'Štítky se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.',
    'labels.retry': 'Zkusit znovu',
    'labels.emptyTitle': 'Zatím žádné štítky',
    'labels.emptyText':
      'Štítek přidáte úkolu v jeho detailu, nebo zápisem @štítek do názvu nového úkolu, třeba „Koupit mléko @nákup“.',
    'labels.counts': '{open} · celkem {total}',
    'labels.rename': 'Přejmenovat',
    'labels.renameLabel': 'Přejmenovat štítek {name}',
    'labels.delete': 'Smazat',
    'labels.deleteLabel': 'Smazat štítek {name}',
    'labels.offline':
      'Přejmenování a smazání štítku funguje jen online, protože mění úkoly ve všech projektech. Po připojení to půjde.',
    'labels.rename.title': 'Přejmenovat štítek „{name}“',
    'labels.rename.field': 'Nový název štítku',
    'labels.rename.submit': 'Přejmenovat',
    'labels.rename.mergeSubmit': 'Sloučit',
    'labels.rename.merge':
      'Štítek „{newName}“ už existuje. Úkoly obou štítků se sloučí pod ním; úkol, který má oba, ho bude mít jednou.',
    'labels.rename.hint':
      'Změna se provede na všech úkolech se štítkem, i v archivovaných projektech. Jde vrátit tlačítkem Zpět.',
    'labels.delete.title': 'Smazat štítek „{name}“?',
    'labels.delete.body':
      'Štítek se odebere všem úkolům, které ho mají ({tasks}), i v archivovaných projektech. Úkoly zůstanou, jen bez tohoto štítku.',
    'labels.delete.undo': 'Jde vrátit tlačítkem Zpět.',
    'labels.toast.renamed': 'Štítek „{name}“ přejmenován na „{newName}“ ({tasks})',
    'labels.toast.merged': 'Štítek „{name}“ sloučen do „{newName}“ ({tasks})',
    'labels.toast.deleted': 'Štítek „{name}“ smazán ({tasks})',
  },

  en: {
    'labels.chip': 'label',
    'labels.title': 'Labels',
    'labels.none': 'None',
    'labels.add': 'Add a label',
    'labels.addPlaceholder': 'Add a label…',
    'labels.remove': 'Remove label {name}',
    'labels.full': 'A task can have at most {max} labels. Remove one first.',
    'labels.error.invalid':
      'A label is a single word of letters, digits, _ and -, at most {max} characters. Remove spaces and other characters.',
    'labels.error.limit': 'A task can have at most {max} labels. Remove one first.',

    'labels.page.title': 'Labels',
    'labels.page.subtitle': '{labels} on tasks',
    'labels.loading': 'Loading labels…',
    'labels.loadFailed': 'Couldn’t load labels. Check your connection and try again.',
    'labels.retry': 'Try again',
    'labels.emptyTitle': 'No labels yet',
    'labels.emptyText':
      'Add a label to a task in its details, or write @label in the title of a new task, e.g. “Buy milk @shopping”.',
    'labels.counts': '{open} · {total} in total',
    'labels.rename': 'Rename',
    'labels.renameLabel': 'Rename label {name}',
    'labels.delete': 'Delete',
    'labels.deleteLabel': 'Delete label {name}',
    'labels.offline':
      'Renaming and deleting a label works only online, because it changes tasks in all projects. It will work once you reconnect.',
    'labels.rename.title': 'Rename label “{name}”',
    'labels.rename.field': 'New label name',
    'labels.rename.submit': 'Rename',
    'labels.rename.mergeSubmit': 'Merge',
    'labels.rename.merge':
      'The label “{newName}” already exists. The tasks of both labels are merged under it; a task that has both keeps it once.',
    'labels.rename.hint':
      'The change applies to all tasks with the label, including archived projects. You can undo it with the Undo button.',
    'labels.delete.title': 'Delete label “{name}”?',
    'labels.delete.body':
      'The label is removed from every task that has it ({tasks}), including archived projects. The tasks stay, just without this label.',
    'labels.delete.undo': 'You can undo it with the Undo button.',
    'labels.toast.renamed': 'Label “{name}” renamed to “{newName}” ({tasks})',
    'labels.toast.merged': 'Label “{name}” merged into “{newName}” ({tasks})',
    'labels.toast.deleted': 'Label “{name}” deleted ({tasks})',
  },
};
