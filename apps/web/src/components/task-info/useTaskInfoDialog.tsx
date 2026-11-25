import { type ReactNode, useCallback, useState } from 'react';
import { TaskInfoDialog } from './TaskInfoDialog';

/**
 * Owns the open/closed state of one Task Information dialog. Mount `element` once (e.g. in
 * the app shell) and call `open(uid)` from the table, toolbar or Gantt chart.
 */
export const useTaskInfoDialog = (): { open: (uid: number) => void; element: ReactNode } => {
  const [uid, setUid] = useState<number | null>(null);
  const [isOpen, setOpen] = useState(false);
  const open = useCallback((next: number) => {
    setUid(next);
    setOpen(true);
  }, []);
  return { open, element: <TaskInfoDialog uid={uid} open={isOpen} onOpenChange={setOpen} /> };
};
