import type { Locale } from '../config.js';
import enCommon from './en/common.json' with { type: 'json' };
import enTasks from './en/tasks.json' with { type: 'json' };
import enTaskInfo from './en/taskinfo.json' with { type: 'json' };
import enResources from './en/resources.json' with { type: 'json' };
import enCalendars from './en/calendars.json' with { type: 'json' };
import enViews from './en/views.json' with { type: 'json' };
import enUsage from './en/usage.json' with { type: 'json' };
import enTableUi from './en/tableui.json' with { type: 'json' };
import enOvoTask from './en/ovotask.json' with { type: 'json' };
import enOutput from './en/output.json' with { type: 'json' };
import lvCommon from './lv/common.json' with { type: 'json' };
import lvTasks from './lv/tasks.json' with { type: 'json' };
import lvTaskInfo from './lv/taskinfo.json' with { type: 'json' };
import lvResources from './lv/resources.json' with { type: 'json' };
import lvCalendars from './lv/calendars.json' with { type: 'json' };
import lvViews from './lv/views.json' with { type: 'json' };
import lvUsage from './lv/usage.json' with { type: 'json' };
import lvTableUi from './lv/tableui.json' with { type: 'json' };
import lvOvoTask from './lv/ovotask.json' with { type: 'json' };
import lvOutput from './lv/output.json' with { type: 'json' };
import nlCommon from './nl/common.json' with { type: 'json' };
import nlTasks from './nl/tasks.json' with { type: 'json' };
import nlTaskInfo from './nl/taskinfo.json' with { type: 'json' };
import nlResources from './nl/resources.json' with { type: 'json' };
import nlCalendars from './nl/calendars.json' with { type: 'json' };
import nlViews from './nl/views.json' with { type: 'json' };
import nlUsage from './nl/usage.json' with { type: 'json' };
import nlTableUi from './nl/tableui.json' with { type: 'json' };
import nlOvoTask from './nl/ovotask.json' with { type: 'json' };
import nlOutput from './nl/output.json' with { type: 'json' };
import roCommon from './ro/common.json' with { type: 'json' };
import roTasks from './ro/tasks.json' with { type: 'json' };
import roTaskInfo from './ro/taskinfo.json' with { type: 'json' };
import roResources from './ro/resources.json' with { type: 'json' };
import roCalendars from './ro/calendars.json' with { type: 'json' };
import roViews from './ro/views.json' with { type: 'json' };
import roUsage from './ro/usage.json' with { type: 'json' };
import roTableUi from './ro/tableui.json' with { type: 'json' };
import roOvoTask from './ro/ovotask.json' with { type: 'json' };
import roOutput from './ro/output.json' with { type: 'json' };
import ruCommon from './ru/common.json' with { type: 'json' };
import ruTasks from './ru/tasks.json' with { type: 'json' };
import ruTaskInfo from './ru/taskinfo.json' with { type: 'json' };
import ruResources from './ru/resources.json' with { type: 'json' };
import ruCalendars from './ru/calendars.json' with { type: 'json' };
import ruViews from './ru/views.json' with { type: 'json' };
import ruUsage from './ru/usage.json' with { type: 'json' };
import ruTableUi from './ru/tableui.json' with { type: 'json' };
import ruOvoTask from './ru/ovotask.json' with { type: 'json' };
import ruOutput from './ru/output.json' with { type: 'json' };
import ukCommon from './uk/common.json' with { type: 'json' };
import ukTasks from './uk/tasks.json' with { type: 'json' };
import ukTaskInfo from './uk/taskinfo.json' with { type: 'json' };
import ukResources from './uk/resources.json' with { type: 'json' };
import ukCalendars from './uk/calendars.json' with { type: 'json' };
import ukViews from './uk/views.json' with { type: 'json' };
import ukUsage from './uk/usage.json' with { type: 'json' };
import ukTableUi from './uk/tableui.json' with { type: 'json' };
import ukOvoTask from './uk/ovotask.json' with { type: 'json' };
import ukOutput from './uk/output.json' with { type: 'json' };

export const NAMESPACES = ['common', 'tasks', 'taskinfo', 'resources', 'calendars', 'views', 'usage', 'tableui', 'ovotask', 'output'] as const;
export type Namespace = (typeof NAMESPACES)[number];

export type Catalog = Record<string, unknown>;
export type LocaleBundle = Record<Namespace, Catalog>;

/**
 * All catalogs, bundled. The whole set is small (a few KB per language), so unlike a web
 * app with hundreds of screens there is no need for per-language chunks yet.
 */
export const resources: Record<Locale, LocaleBundle> = {
  lv: { common: lvCommon, tasks: lvTasks, taskinfo: lvTaskInfo, resources: lvResources, calendars: lvCalendars, views: lvViews, usage: lvUsage, tableui: lvTableUi, ovotask: lvOvoTask, output: lvOutput },
  en: { common: enCommon, tasks: enTasks, taskinfo: enTaskInfo, resources: enResources, calendars: enCalendars, views: enViews, usage: enUsage, tableui: enTableUi, ovotask: enOvoTask, output: enOutput },
  ru: { common: ruCommon, tasks: ruTasks, taskinfo: ruTaskInfo, resources: ruResources, calendars: ruCalendars, views: ruViews, usage: ruUsage, tableui: ruTableUi, ovotask: ruOvoTask, output: ruOutput },
  uk: { common: ukCommon, tasks: ukTasks, taskinfo: ukTaskInfo, resources: ukResources, calendars: ukCalendars, views: ukViews, usage: ukUsage, tableui: ukTableUi, ovotask: ukOvoTask, output: ukOutput },
  ro: { common: roCommon, tasks: roTasks, taskinfo: roTaskInfo, resources: roResources, calendars: roCalendars, views: roViews, usage: roUsage, tableui: roTableUi, ovotask: roOvoTask, output: roOutput },
  nl: { common: nlCommon, tasks: nlTasks, taskinfo: nlTaskInfo, resources: nlResources, calendars: nlCalendars, views: nlViews, usage: nlUsage, tableui: nlTableUi, ovotask: nlOvoTask, output: nlOutput },
};

export * from './units.js';
