/**
 * Společné texty: počty (množné číslo), termíny, chyby podle `code`, import a validace.
 * Plurály: čeština `one` (1) / `few` (2–4) / `other` (0, 5+), angličtina `one` / `other`.
 */
export default {
  cs: {
    // ---------- počty ----------
    'count.tasks': { one: '{count} úkol', few: '{count} úkoly', other: '{count} úkolů' },
    // počet bez čísla (číslo je vidět vedle, N14 sbalený sloupec)
    'count.tasksWord': { one: 'úkol', few: 'úkoly', other: 'úkolů' },
    'count.openTasksWord': {
      one: 'otevřený úkol',
      few: 'otevřené úkoly',
      other: 'otevřených úkolů',
    },
    'count.subtasks': {
      one: '{count} pod-úkol',
      few: '{count} pod-úkoly',
      other: '{count} pod-úkolů',
    },
    'count.sections': { one: '{count} oddíl', few: '{count} oddíly', other: '{count} oddílů' },
    'count.projects': {
      one: '{count} projekt',
      few: '{count} projekty',
      other: '{count} projektů',
    },
    'count.open': { one: '{count} otevřený', few: '{count} otevřené', other: '{count} otevřených' },
    'count.openTasks': {
      one: '{count} otevřený úkol',
      few: '{count} otevřené úkoly',
      other: '{count} otevřených úkolů',
    },
    'count.activeProjects': {
      one: '{count} aktivní projekt',
      few: '{count} aktivní projekty',
      other: '{count} aktivních projektů',
    },
    'count.items': { one: '{count} položka', few: '{count} položky', other: '{count} položek' },
    'count.changes': { one: '{count} změna', few: '{count} změny', other: '{count} změn' },
    'count.days': { one: '{count} den', few: '{count} dny', other: '{count} dní' },
    'count.labels': { one: '{count} štítek', few: '{count} štítky', other: '{count} štítků' },
    'list.and': '{a} a {b}',

    // ---------- termíny ----------
    'due.overdue': 'Po termínu · {date}',
    'due.today': 'Dnes',
    'due.tomorrow': 'Zítra',

    // ---------- priorita ----------
    'priority.high': 'Vysoká',
    'priority.medium': 'Střední',
    'priority.low': 'Nízká',
    'priority.none': 'Žádná',

    // ---------- toasty příkazů ----------
    'toast.completed': 'Dokončeno',
    'toast.completedWithSubtasks': {
      one: 'Dokončeno včetně {count} pod-úkolu',
      few: 'Dokončeno včetně {count} pod-úkolů',
      other: 'Dokončeno včetně {count} pod-úkolů',
    },
    'toast.reopened': 'Úkol znovu otevřen',

    // ---------- validace ----------
    'validation.required': 'Název je povinný. Napište aspoň jedno písmeno.',
    'validation.requiredEsc': 'Název je povinný. Napište aspoň jedno písmeno nebo stiskněte Esc.',
    'validation.tooLong': 'Název může mít nejvýš {max} znaků. Zkraťte ho.',
    'validation.passwordRequired': 'Zadejte heslo.',

    // ---------- chyby podle `code` (každá s řešením) ----------
    'error.VALIDATION': 'Zadaná hodnota není platná. Zkontrolujte ji a zkuste to znovu.',
    'error.UNAUTHORIZED': 'Přihlášení vypršelo. Přihlaste se prosím znovu.',
    'error.SESSION_REVOKED':
      'Přihlášení na tomto zařízení bylo ukončeno na jiném zařízení. Přihlaste se prosím znovu.',
    'error.NOT_FOUND':
      'Položka už neexistuje, možná byla smazána na jiném zařízení. Obnovte stránku a zkuste to znovu.',
    'error.PROJECT_ARCHIVED':
      'Archivovaný projekt je jen pro čtení. Obnovte ho z archivu a zkuste to znovu.',
    'error.LAST_SECTION':
      'Projekt musí mít aspoň jeden oddíl. Nejdřív přidejte nový oddíl a potom smažte tento.',
    'error.MOVE_INTO_SELF':
      'Úkol nejde přesunout do sebe ani do vlastního pod-úkolu. Vyberte jiné místo.',
    'error.UNDO_STALE':
      'Tuto akci už nejde vrátit, protože se data mezitím změnila. Upravte je prosím ručně.',
    'error.RATE_LIMITED': 'Příliš mnoho pokusů za krátkou dobu. Chvíli počkejte a zkuste to znovu.',
    'error.QUERY_TIMEOUT': 'Server nestihl data načíst včas. Zkuste to za chvíli znovu.',
    'error.INTERNAL': 'Na straně serveru se něco pokazilo. Zkuste to za chvíli znovu.',
    'error.NETWORK': 'Nepodařilo se spojit se serverem. Zkontrolujte připojení a zkuste to znovu.',
    'error.TRASH_CONFLICT':
      'Položka už mezi daty je (byla obnovena jinak, třeba tlačítkem Zpět). Koš se aktualizoval.',
    'error.SECTION_ARCHIVED':
      'Oddíl je archivovaný a jeho úkoly jdou jen číst. Obnovte ho v menu projektu (Archivované oddíly).',
    'error.TRASH_TARGET_MISSING':
      'Projekt, do kterého položka patřila, je smazaný. Obnovte z koše nejdřív projekt.',
    'error.EMAIL_TAKEN':
      'Účet s tímto e-mailem už existuje. Přihlaste se, nebo použijte jiný e-mail.',
    'error.REGISTRATION_CLOSED':
      'Registrace je na tomto serveru vypnutá. Účet vám může založit správce.',
    'error.INVALID_CODE': 'Kód pozvánky nesouhlasí. Zkontrolujte ho u toho, kdo vás pozval.',
    'error.WRONG_PASSWORD': 'Současné heslo nesouhlasí. Zkontrolujte ho a zkuste to znovu.',
    'error.WEAK_PASSWORD':
      'Tohle heslo patří mezi nejčastější hesla, nebo je to váš e-mail. Zvolte jiné, nejlépe větu, kterou si zapamatujete.',
    'error.QUOTA_EXCEEDED':
      'Účet narazil na limit serveru (počet projektů, oddílů a úkolů nebo velikost poznámek). Smažte, co už nepotřebujete, nebo požádejte správce serveru o vyšší limit.',
    'error.QUOTA_EXCEEDED.retainedBytes':
      'Místo pro koš a vrácení změn (Zpět) je plné, proto se změna neprovedla. Trvale smažte položky v koši, nebo požádejte správce serveru o vyšší limit.',
    'error.QUOTA_EXCEEDED.receipts':
      'Server si pamatuje příliš mnoho nedávných změn z tohoto účtu, proto se změna neprovedla. Zkuste to později, nejstarší záznamy časem vyprší, nebo požádejte správce serveru o vyšší limit.',
    'error.QUOTA_EXCEEDED.free':
      'Účet narazil na limit tarifu Free (počet projektů, oddílů a úkolů nebo velikost poznámek). Smažte, co už nepotřebujete, nebo požádejte správce serveru o placený tarif. Přehled limitů je na stránce Účet.',
    'error.QUOTA_EXCEEDED.labels':
      'Účet už má příliš mnoho různých štítků, proto se změna neprovedla. Smažte nebo sloučte štítky, které nepoužíváte (stránka Štítky), nebo požádejte správce serveru o vyšší limit.',
    'error.QUOTA_EXCEEDED.labelTasks':
      'Změna štítku by se týkala víc než {limit} úkolů, proto se neprovedla. Odeberte štítek z části úkolů ručně a zkuste to znovu.',
    'error.PLAN_REQUIRED':
      'Tahle funkce patří placenému tarifu. Váš tarif a jeho limity najdete na stránce Účet; placený tarif nastaví správce serveru.',
    'error.CROSS_SITE':
      'Požadavek nepřišel ze stránky Onwardu, a proto byl odmítnut. Otevřete aplikaci přímo a zkuste to znovu.',
    'error.COMMAND_EXPIRED':
      'Čekající změna je starší než 14 dní. Zkontrolujte aktuální stav a případně ji proveďte znovu.',
    'error.COMMAND_KEY_CONFLICT':
      'Čekající změnu se nepodařilo bezpečně zopakovat. Načtěte projekt znovu.',

    // ---------- import (N2) ----------
    'import.reason.EMPTY': 'Soubor neobsahuje žádné projekty ani úkoly. Vyberte jiný soubor.',
    'import.reason.TOO_LARGE':
      'Soubor je příliš velký (nejvýš 200 projektů, 2 000 oddílů, 5 000 úkolů a 20 000 řádků CSV). Rozdělte ho na menší části.',
    'import.reason.TOO_LARGE_FILE': 'Soubor je větší než 10 MB. Rozdělte ho na menší části.',
    'import.reason.BACKUP_TOO_LARGE': 'Záloha překročila velikost povolenou serverem.',
    'import.reason.NOT_ONWARD_EXPORT':
      'Tento JSON není záloha z Onwardu. Pro import z jiné aplikace použijte CSV.',
    'import.reason.INVALID_JSON':
      'Záloha je poškozená nebo ručně upravená do neplatné podoby. Použijte původní soubor.',
    'import.reason.BROKEN_REFERENCE':
      'Záloha obsahuje neplatné vazby mezi projekty, oddíly a úkoly. Použijte původní soubor.',
    'import.reason.NO_TITLE_COLUMN':
      'CSV nemá sloupec s názvem úkolu (např. CONTENT, Title nebo Název). Doplňte hlavičku a zkuste to znovu.',
    'import.reason.UNREADABLE':
      'Soubor nejde přečíst. Vyberte soubor JSON nebo CSV v kódování UTF-8.',
    'import.reason.UNSUPPORTED':
      'Podporované jsou zálohy .jsonl a .json z Onwardu a soubory .csv. Vyberte jiný soubor.',
    'import.warning.line': 'Řádek {line}: {text}',
    'import.warning.TEXT_TRUNCATED': 'Příliš dlouhý text byl zkrácen.',
    'import.warning.TITLE_EMPTY_SKIPPED': 'Řádek bez názvu byl vynechán.',
    'import.warning.TITLE_EMPTY_RENAMED': 'Úkol bez názvu dostal název „Bez názvu“.',
    'import.warning.NOTE_WITHOUT_TASK': 'Poznámka bez úkolu nad ní byla vynechána.',
    'import.warning.UNKNOWN_TYPE': 'Neznámý typ řádku „{value}“, řádek byl vynechán.',
    'import.warning.PRIORITY_IGNORED': 'Prioritě „{value}“ nerozumíme, úkol je bez priority.',
    'import.warning.DATE_IGNORED':
      'Termínu „{value}“ nerozumíme (použijte RRRR-MM-DD nebo D. M. RRRR), úkol je bez termínu.',
    'import.warning.REPEAT_IGNORED': 'Opakování úkolu nerozumíme, úkol je bez opakování.',
    'import.warning.INDENT_FIXED': 'Zanoření přeskočilo úroveň, úkol byl zařazen o úroveň výš.',
    'import.warning.DONE_CASCADED': '„{value}“ je pod hotovým úkolem, proto je také hotový.',
    'import.warning.LABEL_IGNORED':
      'Štítku nerozumíme (štítek je jedno slovo z písmen, číslic, _ a -, nejvýš 40 znaků), proto byl vynechán.',
    'import.warning.LABELS_TRUNCATED': 'Úkol měl víc než 10 štítků, ponecháno je prvních 10.',
    'import.warning.other': 'Část dat byla upravena.',
  },

  en: {
    'count.tasks': { one: '{count} task', other: '{count} tasks' },
    'count.tasksWord': { one: 'task', other: 'tasks' },
    'count.openTasksWord': { one: 'open task', other: 'open tasks' },
    'count.subtasks': { one: '{count} subtask', other: '{count} subtasks' },
    'count.sections': { one: '{count} section', other: '{count} sections' },
    'count.projects': { one: '{count} project', other: '{count} projects' },
    'count.open': { one: '{count} open', other: '{count} open' },
    'count.openTasks': { one: '{count} open task', other: '{count} open tasks' },
    'count.activeProjects': { one: '{count} active project', other: '{count} active projects' },
    'count.items': { one: '{count} item', other: '{count} items' },
    'count.changes': { one: '{count} change', other: '{count} changes' },
    'count.days': { one: '{count} day', other: '{count} days' },
    'count.labels': { one: '{count} label', other: '{count} labels' },
    'list.and': '{a} and {b}',

    'due.overdue': 'Overdue · {date}',
    'due.today': 'Today',
    'due.tomorrow': 'Tomorrow',

    'priority.high': 'High',
    'priority.medium': 'Medium',
    'priority.low': 'Low',
    'priority.none': 'None',

    'toast.completed': 'Completed',
    'toast.completedWithSubtasks': {
      one: 'Completed with {count} subtask',
      other: 'Completed with {count} subtasks',
    },
    'toast.reopened': 'Task reopened',

    'validation.required': 'A name is required. Type at least one character.',
    'validation.requiredEsc': 'A name is required. Type at least one character or press Esc.',
    'validation.tooLong': 'The name can have at most {max} characters. Please shorten it.',
    'validation.passwordRequired': 'Enter your password.',

    'error.VALIDATION': 'The value is not valid. Check it and try again.',
    'error.UNAUTHORIZED': 'Your session has expired. Please sign in again.',
    'error.SESSION_REVOKED':
      'You were signed out on this device from another device. Please sign in again.',
    'error.NOT_FOUND':
      'The item no longer exists; it may have been deleted on another device. Reload the page and try again.',
    'error.PROJECT_ARCHIVED':
      'An archived project is read-only. Restore it from the archive and try again.',
    'error.LAST_SECTION':
      'A project needs at least one section. Add a new section first, then delete this one.',
    'error.MOVE_INTO_SELF':
      'A task cannot be moved into itself or its own subtask. Choose a different place.',
    'error.UNDO_STALE':
      'This action can no longer be undone because the data has changed since. Please fix it manually.',
    'error.RATE_LIMITED': 'Too many attempts in a short time. Wait a moment and try again.',
    'error.QUERY_TIMEOUT': 'The server could not load the data in time. Try again in a moment.',
    'error.INTERNAL': 'Something went wrong on the server. Try again in a moment.',
    'error.NETWORK': 'Could not reach the server. Check your connection and try again.',
    'error.TRASH_CONFLICT':
      'The item is already back (restored another way, e.g. with Undo). The trash has been refreshed.',
    'error.SECTION_ARCHIVED':
      'The section is archived and its tasks are read-only. Restore it from the project menu (Archived sections).',
    'error.TRASH_TARGET_MISSING':
      'The project this item belonged to is deleted. Restore the project from the trash first.',
    'error.EMAIL_TAKEN': 'An account with this email already exists. Sign in or use another email.',
    'error.REGISTRATION_CLOSED':
      'Registration is turned off on this server. The administrator can create an account for you.',
    'error.INVALID_CODE': 'The invitation code does not match. Check it with whoever invited you.',
    'error.WRONG_PASSWORD': 'The current password does not match. Check it and try again.',
    'error.WEAK_PASSWORD':
      'This password is one of the most common passwords or matches your email. Choose another one, ideally a sentence you will remember.',
    'error.QUOTA_EXCEEDED':
      'Your account has reached a server limit (number of projects, sections and tasks, or the size of notes). Delete what you no longer need, or ask the server administrator for a higher limit.',
    'error.QUOTA_EXCEEDED.retainedBytes':
      'The space for the trash and Undo is full, so the change was not made. Permanently delete items in the trash, or ask the server administrator for a higher limit.',
    'error.QUOTA_EXCEEDED.receipts':
      'The server remembers too many recent changes from this account, so the change was not made. Try again later, the oldest records expire over time, or ask the server administrator for a higher limit.',
    'error.QUOTA_EXCEEDED.free':
      'Your account has reached a limit of the Free plan (number of projects, sections and tasks, or the size of notes). Delete what you no longer need, or ask the server administrator for the paid plan. The limits are listed on the Account page.',
    'error.QUOTA_EXCEEDED.labels':
      'Your account already has too many distinct labels, so the change was not made. Delete or merge labels you no longer use (Labels page), or ask the server administrator for a higher limit.',
    'error.QUOTA_EXCEEDED.labelTasks':
      'Changing the label would affect more than {limit} tasks, so it was not made. Remove the label from some tasks manually and try again.',
    'error.PLAN_REQUIRED':
      'This feature is part of the paid plan. Your plan and its limits are on the Account page; the server administrator sets up the paid plan.',
    'error.CROSS_SITE':
      'The request did not come from the Onward page and was rejected. Open the app directly and try again.',
    'error.COMMAND_EXPIRED':
      'The queued change is over 14 days old. Check the current state and make it again if needed.',
    'error.COMMAND_KEY_CONFLICT':
      'The queued change could not be retried safely. Reload the project.',

    'import.reason.EMPTY': 'The file contains no projects or tasks. Choose another file.',
    'import.reason.TOO_LARGE':
      'The file is too large (at most 200 projects, 2,000 sections, 5,000 tasks and 20,000 CSV rows). Split it into smaller parts.',
    'import.reason.TOO_LARGE_FILE': 'The file is larger than 10 MB. Split it into smaller parts.',
    'import.reason.BACKUP_TOO_LARGE': 'The backup exceeds the size allowed by the server.',
    'import.reason.NOT_ONWARD_EXPORT':
      'This JSON is not an Onward backup. To import from another app, use CSV.',
    'import.reason.INVALID_JSON':
      'The backup is damaged or was edited into an invalid shape. Use the original file.',
    'import.reason.BROKEN_REFERENCE':
      'The backup contains invalid links between projects, sections and tasks. Use the original file.',
    'import.reason.NO_TITLE_COLUMN':
      'The CSV has no column with the task name (e.g. CONTENT, Title or Name). Add the header and try again.',
    'import.reason.UNREADABLE': 'The file cannot be read. Choose a JSON or CSV file in UTF-8.',
    'import.reason.UNSUPPORTED':
      'Supported files are .jsonl and .json Onward backups and .csv files. Choose another file.',
    'import.warning.line': 'Line {line}: {text}',
    'import.warning.TEXT_TRUNCATED': 'A text that was too long has been shortened.',
    'import.warning.TITLE_EMPTY_SKIPPED': 'A row without a name was skipped.',
    'import.warning.TITLE_EMPTY_RENAMED': 'A task without a name was named “Untitled”.',
    'import.warning.NOTE_WITHOUT_TASK': 'A note without a task above it was skipped.',
    'import.warning.UNKNOWN_TYPE': 'Unknown row type “{value}”; the row was skipped.',
    'import.warning.PRIORITY_IGNORED': 'Priority “{value}” was not understood; the task has none.',
    'import.warning.DATE_IGNORED':
      'Due date “{value}” was not understood (use YYYY-MM-DD or D. M. YYYY); the task has none.',
    'import.warning.REPEAT_IGNORED':
      'The repeat rule was not understood; the task does not repeat.',
    'import.warning.INDENT_FIXED': 'The indent skipped a level; the task was placed one level up.',
    'import.warning.DONE_CASCADED': '“{value}” is under a completed task, so it is completed too.',
    'import.warning.LABEL_IGNORED':
      'A label was not understood (a label is a single word of letters, digits, _ and -, at most 40 characters), so it was skipped.',
    'import.warning.LABELS_TRUNCATED': 'A task had more than 10 labels; the first 10 are kept.',
    'import.warning.other': 'Some data was adjusted.',
  },
};
