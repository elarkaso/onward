import { ToastRegion } from '../../ui/Toast.jsx';
import { useUndoStore } from './store.js';
import { useUndo } from './undo.js';

/** Napojí `ToastRegion` na store a „Zpět“. */
export function ToastHost() {
  const toast = useUndoStore((s) => s.toast);
  const dismiss = useUndoStore((s) => s.dismissToast);
  const undo = useUndo();
  return (
    <ToastRegion
      toast={toast}
      onClose={dismiss}
      onAction={() => {
        const current = toast;
        dismiss();
        if (current?.onAction) current.onAction();
        else undo(current?.opId);
      }}
    />
  );
}
