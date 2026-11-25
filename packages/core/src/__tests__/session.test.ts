import { describe, expect, it } from 'vitest';
import { renameTask, setTaskExpanded } from '../document/edits.js';
import { DocumentSession } from '../document/session.js';
import { parseProjectDocument } from '../model/document.js';

const doc = () =>
  parseProjectDocument({
    tasks: [
      { uid: 0, id: 0, name: 'Project', outlineLevel: 0, summary: true },
      { uid: 1, id: 1, name: 'A', outlineLevel: 1, parentUid: 0, summary: true },
      { uid: 2, id: 2, name: 'B', outlineLevel: 2, parentUid: 1 },
    ],
  });

describe('DocumentSession', () => {
  it('records edits and undoes/redoes them', () => {
    const s = new DocumentSession(doc());
    expect(s.canUndo).toBe(false);
    expect(s.update('Rename', renameTask(2, 'Renamed'))).toBe(true);
    expect(s.doc.tasks[2]!.name).toBe('Renamed');
    expect(s.dirty).toBe(true);
    expect(s.undoLabel).toBe('Rename');
    s.update('Collapse', setTaskExpanded(1, false));
    expect(s.undo()).toBe(true);
    expect(s.doc.tasks[1]!.expanded).toBe(true);
    expect(s.undo()).toBe(true);
    expect(s.doc.tasks[2]!.name).toBe('B');
    expect(s.canUndo).toBe(false);
    expect(s.redo()).toBe(true);
    expect(s.doc.tasks[2]!.name).toBe('Renamed');
    expect(s.canRedo).toBe(true);
  });

  it('skips no-op edits and clears redo on a new edit', () => {
    const s = new DocumentSession(doc());
    expect(s.update('Same name', renameTask(2, 'B'))).toBe(false);
    s.update('Rename', renameTask(2, 'C'));
    s.undo();
    s.update('Rename', renameTask(2, 'D'));
    expect(s.canRedo).toBe(false);
  });

  it('notifies subscribers and resets on replace', () => {
    const s = new DocumentSession(doc());
    let calls = 0;
    const off = s.subscribe(() => calls++);
    s.update('Rename', renameTask(2, 'X'));
    s.replace(doc());
    expect(calls).toBe(2);
    expect(s.canUndo).toBe(false);
    expect(s.dirty).toBe(false);
    off();
  });

  it('parses defaults for a minimal document', () => {
    const d = doc();
    expect(d.project.minutesPerDay).toBe(480);
    expect(d.tasks[2]!.constraintType).toBe('asSoonAsPossible');
    expect(d.tasks[2]!.custom.text).toEqual({});
  });
});
