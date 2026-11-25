import { describe, expect, it } from 'vitest';
import { indicatorFor, setCustomFieldIndicators, setCustomFieldLookup, setCustomFieldValue } from '../document/fields.js';
import { parseProjectDocument } from '../model/document.js';
import { DEFAULT_BAR_STYLES, ViewSettingsSchema } from '../model/view.js';

describe('custom field lookups and indicators', () => {
  it('stores lookup tables and picks the first matching indicator rule', () => {
    const doc = parseProjectDocument({
      tasks: [
        { uid: 0, id: 0, name: 'P', outlineLevel: 0, summary: true },
        { uid: 1, id: 1, name: 'A', outlineLevel: 1, parentUid: 0 },
      ],
    });
    setCustomFieldLookup('text1', [{ value: 'High', description: null }, { value: 'Low', description: 'low risk' }], true)(doc);
    expect(doc.customFields[0]).toMatchObject({ kind: 'text', index: 1, lookupOnly: true });
    setCustomFieldIndicators('number1', [
      { op: 'ge', value: 80, value2: null, icon: 'warning', color: '#dc2626' },
      { op: 'ge', value: 50, value2: null, icon: 'circle', color: '#f59e0b' },
      { op: 'notEmpty', value: null, value2: null, icon: 'check', color: '#15803d' },
    ])(doc);
    const t = doc.tasks[1]!;
    expect(indicatorFor(doc, t, 'number1')).toBeNull(); // empty value: no rule (notEmpty fails)
    setCustomFieldValue(1, 'number1', 90)(doc);
    expect(indicatorFor(doc, t, 'number1')?.icon).toBe('warning');
    setCustomFieldValue(1, 'number1', 60)(doc);
    expect(indicatorFor(doc, t, 'number1')?.icon).toBe('circle');
    setCustomFieldValue(1, 'number1', 10)(doc);
    expect(indicatorFor(doc, t, 'number1')?.icon).toBe('check');
  });

  it('view settings carry bar styles and per-task overrides', () => {
    const v = ViewSettingsSchema.parse({ barStyles: { task: { ...DEFAULT_BAR_STYLES.task, fill: '#123456' } }, taskBars: { '5': { fill: '#ff0000' } } });
    expect(v.barStyles.task!.fill).toBe('#123456');
    expect(v.barStyles.task!.textRight).toBe('resources');
    expect(v.taskBars['5']).toEqual({ fill: '#ff0000' });
    expect(DEFAULT_BAR_STYLES.milestone.start.shape).toBe('diamond');
  });
});
