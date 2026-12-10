import { useState } from 'react';
import { count } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { useSelectionStore } from './selection.js';

/**
 * F4: oznámení pro čtečky obrazovky. Počet vybraných úkolů po každé změně výběru (myš i
 * klávesnice) a „Výběr zrušen“. Oblast `status` je v DOM stále, aby ji čtečky spolehlivě četly.
 */
export function SelectionAnnouncer() {
  const t = useT();
  const size = useSelectionStore((s) => s.ids.size);
  const [previous, setPrevious] = useState(size);
  const [message, setMessage] = useState('');
  // Změna počtu → nové oznámení (úprava stavu při vykreslení, bez dalšího průchodu efektem).
  if (size !== previous) {
    setPrevious(size);
    setMessage(
      size === 0 ? t('bulk.cleared') : t('bulk.selected', { tasks: count('tasks', size) }),
    );
  }

  return (
    <p className="sr-only" role="status">
      {message}
    </p>
  );
}
