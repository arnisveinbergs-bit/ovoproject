import { type ReactNode, useCallback, useState } from 'react';
import { WorkingTimeDialog } from './WorkingTimeDialog';

/**
 * Owns the open/closed state of one Working Time dialog. Mount `element` once (in the app
 * shell) and call `open(calendarUid?)` from the toolbar, the Resource Sheet or a task's calendar field.
 */
export const useWorkingTimeDialog = (): { open: (calendarUid?: number) => void; element: ReactNode } => {
  const [isOpen, setOpen] = useState(false);
  const [uid, setUid] = useState<number | undefined>(undefined);
  const [generation, setGeneration] = useState(0);
  const open = useCallback((calendarUid?: number) => {
    setUid(calendarUid);
    setGeneration((g) => g + 1);
    setOpen(true);
  }, []);
  return { open, element: <WorkingTimeDialog key={generation} open={isOpen} onOpenChange={setOpen} initialCalendarUid={uid} /> };
};
