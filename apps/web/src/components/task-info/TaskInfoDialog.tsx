import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '@/app/store';
import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { AdvancedTab } from './AdvancedTab';
import { GeneralTab } from './GeneralTab';
import { NotesTab } from './NotesTab';
import { PredecessorsTab } from './PredecessorsTab';
import { ResourcesTab } from './ResourcesTab';

export interface TaskInfoDialogProps {
  /** Task to show; the dialog closes itself when the task disappears from the document. */
  uid: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const TABS = ['general', 'predecessors', 'resources', 'advanced', 'notes'] as const;

const tabTrigger = cn(
  '-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-fg-muted outline-none transition-colors',
  'hover:text-fg data-[state=active]:border-accent data-[state=active]:text-fg',
);

/**
 * MS Project style "Task Information" dialog. Every field reads from the live document and
 * writes one `session.update` per commit, so each change is a separate undo step.
 */
export const TaskInfoDialog = ({ uid, open, onOpenChange }: TaskInfoDialogProps) => {
  const { t } = useTranslation('taskinfo');
  const { doc } = useSession();
  const task = uid === null ? undefined : doc.tasks.find((x) => x.uid === uid);

  useEffect(() => {
    if (open && !task) onOpenChange(false);
  }, [open, task, onOpenChange]);

  return (
    <Dialog.Root open={open && task !== undefined} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[720px] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
            'rounded-lg border bg-surface text-fg shadow-panel outline-none',
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b px-5 py-3">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-base font-semibold">{t('title', { name: task?.name || `#${task?.id ?? ''}` })}</Dialog.Title>
              <Dialog.Description className="text-xs text-fg-muted">{t('description')}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button size="icon" className="shrink-0" aria-label={t('common:action.close')} title={t('common:action.close')}>
                <X className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>

          {task ? (
            <Tabs.Root defaultValue="general" className="flex min-h-0 flex-1 flex-col">
              <Tabs.List className="flex gap-1 border-b px-5" aria-label={t('common:action.taskInfo')}>
                {TABS.map((tab) => (
                  <Tabs.Trigger key={tab} value={tab} className={tabTrigger}>
                    {tab === 'resources' ? t('calendars:tab.resources') : t(`tab.${tab}`)}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                <Tabs.Content value="general" className="outline-none">
                  <GeneralTab task={task} doc={doc} />
                </Tabs.Content>
                <Tabs.Content value="predecessors" className="outline-none">
                  <PredecessorsTab task={task} doc={doc} />
                </Tabs.Content>
                <Tabs.Content value="resources" className="outline-none">
                  <ResourcesTab task={task} doc={doc} />
                </Tabs.Content>
                <Tabs.Content value="advanced" className="outline-none">
                  <AdvancedTab task={task} doc={doc} />
                </Tabs.Content>
                <Tabs.Content value="notes" className="flex min-h-64 flex-col outline-none">
                  <NotesTab task={task} doc={doc} />
                </Tabs.Content>
              </div>
            </Tabs.Root>
          ) : null}

          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Dialog.Close asChild>
              <Button variant="primary">{t('common:action.close')}</Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
