import { type ReactNode, useCallback, useState } from 'react';
import { ProjectInfoDialog } from './ProjectInfoDialog';

/** Owns the open/closed state of the Project Information dialog; mount `element` once and call `open()`. */
export const useProjectInfoDialog = (): { open: () => void; element: ReactNode } => {
  const [isOpen, setOpen] = useState(false);
  const open = useCallback(() => setOpen(true), []);
  return { open, element: <ProjectInfoDialog open={isOpen} onOpenChange={setOpen} /> };
};
