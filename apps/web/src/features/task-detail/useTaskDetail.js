import { childProgress, childrenOf } from '@onward/domain';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { nameError } from '../../errors.js';
import { useT } from '../../i18n/index.js';
import { ancestorChain } from '../project/model.js';
import { useViewStore } from '../project/viewStore.js';

export function useTaskDetail({ state, task, today, actions, readOnly, onMove, onDelete }) {
  const t = useT();
  const project = state.projects.get(task.projectId);
  const section = state.sections.get(task.sectionId);
  const ancestors = ancestorChain(state, task._id);
  const subtaskCount = childrenOf(state, task._id).length;
  const [title, setTitle] = useState(task.title);
  const [titleError, setTitleError] = useState(null);
  const [note, setNote] = useState(task.note);
  const titleFocused = useRef(false);
  const noteFocused = useRef(false);

  // Změna ze serveru (např. Zpět) se promítne, když uživatel právě nepíše.
  useEffect(() => {
    if (!titleFocused.current) setTitle(task.title);
  }, [task.title]);
  useEffect(() => {
    if (!noteFocused.current) setNote(task.note);
  }, [task.note]);

  function commitTitle() {
    titleFocused.current = false;
    const problem = nameError(title, { max: 500 });
    if (problem) {
      setTitleError(problem);
      return;
    }
    setTitleError(null);
    const trimmed = title.trim();
    if (trimmed !== task.title) actions.update(task._id, { title: trimmed });
    else setTitle(task.title);
  }

  function commitNote() {
    noteFocused.current = false;
    if (note !== task.note) actions.update(task._id, { note });
  }

  function onTitleKeyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setTitle(task.title);
      setTitleError(null);
      titleFocused.current = false;
      event.currentTarget.blur();
    }
  }

  const move = () => onMove(task);
  const remove = () => onDelete(task);
  const menuItems = readOnly
    ? []
    : [
        {
          id: 'indent',
          label: t('project.menu.indent'),
          icon: 'indent',
          disabled: !actions.canIndent(task._id),
          onAction: () => actions.indent(task._id),
        },
        {
          id: 'outdent',
          label: t('project.menu.outdent'),
          icon: 'outdent',
          disabled: !actions.canOutdent(task._id),
          onAction: () => actions.outdent(task._id),
        },
        {
          id: 'move',
          label: t('project.menu.move'),
          icon: 'move',
          onAction: move,
        },
        {
          id: 'delete',
          label: t('project.menu.delete'),
          icon: 'trash',
          danger: true,
          separatorBefore: true,
          onAction: remove,
        },
      ];

  return {
    project,
    section,
    ancestors,
    subtaskCount,
    move,
    remove,
    menuItems,
    titleError,
    titleField: {
      value: title,
      onFocus: () => {
        titleFocused.current = true;
      },
      onChange: (event) => {
        setTitle(event.target.value);
        setTitleError(null);
      },
      onBlur: commitTitle,
      onKeyDown: onTitleKeyDown,
    },
    noteField: {
      value: note,
      onFocus: () => {
        noteFocused.current = true;
      },
      onChange: (event) => setNote(event.target.value),
      onBlur: commitNote,
    },
    toggleDone: () => actions.complete(task),
    setPriority: (priority) => {
      if (priority !== task.priority) actions.update(task._id, { priority });
    },
    setDue: (due) => actions.update(task._id, { due }),
    // I11: opakování potřebuje termín. Úkol bez termínu dostane dnešek ve stejném příkazu,
    // aby „Zpět“ vrátilo obojí a server nikdy neviděl pravidlo bez termínu.
    setRepeat: (repeat) =>
      actions.update(task._id, repeat && !task.due ? { due: today, repeat } : { repeat }),
    // F3: celé nové pole štítků (`[]` odebere všechny), doména ho normalizuje a seřadí.
    setLabels: (labels) => actions.update(task._id, { labels }),
  };
}

export function useTaskSubtree(state, task, mobile) {
  const expanded = useViewStore((s) => s.expanded);
  const setExpanded = useViewStore((s) => s.setExpanded);
  const [roving, setRoving] = useState(null);
  const [adding, setAdding] = useState(false);
  const run = useCommand();
  const rows = useMemo(() => {
    const out = [];
    const walk = (parent, depth) => {
      for (const child of childrenOf(state, parent._id)) {
        const kids = childrenOf(state, child._id);
        out.push({
          task: child,
          depth,
          hasChildren: kids.length > 0,
          progress: kids.length ? childProgress(state, child._id) : null,
        });
        if (!mobile && kids.length && expanded.has(child._id)) walk(child, depth + 1);
      }
    };
    walk(task, 0);
    return out;
  }, [state, task, expanded, mobile]);

  function addTask({ title, due, priority, repeat, labels }) {
    setExpanded(task._id, true);
    run('task.create', {
      id: crypto.randomUUID(),
      sectionId: task.sectionId,
      parentId: task._id,
      title,
      due,
      priority,
      repeat,
      labels,
    });
  }

  return {
    rows,
    progress: childProgress(state, task._id),
    expanded,
    tabbable: rows.some((row) => row.task._id === roving) ? roving : rows[0]?.task._id,
    onToggleExpanded: (child) => setExpanded(child._id),
    onFocusRow: (child) => setRoving(child._id),
    draft: {
      open: adding,
      onOpen: () => setAdding(true),
      onClose: () => setAdding(false),
      onSubmit: addTask,
    },
  };
}
