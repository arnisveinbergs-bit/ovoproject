import { setTaskNotes } from '@ovoproject/core';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { session } from '@/app/store';
import { TextAreaField } from './fields';
import type { TabProps } from './GeneralTab';

export const NotesTab = ({ task }: TabProps) => {
  const { t } = useTranslation('taskinfo');
  const id = useId();
  return (
    <TextAreaField
      id={`${id}-notes`}
      label={t('tasks:column.notes')}
      value={task.notes ?? ''}
      placeholder={t('notes.placeholder')}
      onCommit={(text) => {
        session.update(t('common:edit.notes'), setTaskNotes(task.uid, text));
      }}
    />
  );
};
