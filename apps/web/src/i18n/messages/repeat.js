/** F2: opakované úkoly (souhrn pravidla, editor v detailu, toast po dokončení výskytu). */
export default {
  cs: {
    // Souhrn pravidla: „Každý týden v po a pá“, „Každé 3 dny od dokončení“.
    'repeat.every.day': {
      one: 'Každý den',
      few: 'Každé {count} dny',
      other: 'Každých {count} dní',
    },
    'repeat.every.week': {
      one: 'Každý týden',
      few: 'Každé {count} týdny',
      other: 'Každých {count} týdnů',
    },
    'repeat.every.month': {
      one: 'Každý měsíc',
      few: 'Každé {count} měsíce',
      other: 'Každých {count} měsíců',
    },
    'repeat.weekdaysOnly': 'Pracovní dny',
    'repeat.onDays': '{base} v {days}',
    'repeat.onMonthDay': '{base} {day}.',
    'repeat.fromDone': '{base} od dokončení',
    'repeat.none': 'Neopakuje se',

    // Editor v detailu úkolu.
    'repeat.label': 'Opakování',
    'repeat.off': 'Žádné',
    'repeat.unit.day': 'Denně',
    'repeat.unit.week': 'Týdně',
    'repeat.unit.month': 'Měsíčně',
    'repeat.interval.every': { one: 'Každý', few: 'Každé', other: 'Každých' },
    'repeat.interval.day': { one: 'den', few: 'dny', other: 'dní' },
    'repeat.interval.week': { one: 'týden', few: 'týdny', other: 'týdnů' },
    'repeat.interval.month': { one: 'měsíc', few: 'měsíce', other: 'měsíců' },
    'repeat.weekdays': 'Dny v týdnu',
    'repeat.from': 'Počítat od',
    'repeat.from.due': 'Od termínu',
    'repeat.from.done': 'Od dokončení',
    'repeat.summaryLabel': 'Souhrn opakování',

    // Toast po dokončení výskytu.
    'repeat.toast.nextDue': 'Další termín: {date}',
  },
  en: {
    'repeat.every.day': { one: 'Every day', other: 'Every {count} days' },
    'repeat.every.week': { one: 'Every week', other: 'Every {count} weeks' },
    'repeat.every.month': { one: 'Every month', other: 'Every {count} months' },
    'repeat.weekdaysOnly': 'Weekdays',
    'repeat.onDays': '{base} on {days}',
    'repeat.onMonthDay': '{base} on day {day}',
    'repeat.fromDone': '{base} from completion',
    'repeat.none': 'Does not repeat',

    'repeat.label': 'Repeat',
    'repeat.off': 'None',
    'repeat.unit.day': 'Daily',
    'repeat.unit.week': 'Weekly',
    'repeat.unit.month': 'Monthly',
    'repeat.interval.every': { one: 'Every', other: 'Every' },
    'repeat.interval.day': { one: 'day', other: 'days' },
    'repeat.interval.week': { one: 'week', other: 'weeks' },
    'repeat.interval.month': { one: 'month', other: 'months' },
    'repeat.weekdays': 'Days of the week',
    'repeat.from': 'Count from',
    'repeat.from.due': 'From due date',
    'repeat.from.done': 'From completion',
    'repeat.summaryLabel': 'Repeat summary',

    'repeat.toast.nextDue': 'Next due: {date}',
  },
};
