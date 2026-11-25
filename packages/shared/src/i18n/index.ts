import type { Locale } from '../config.js';
import enCommon from './en/common.json' with { type: 'json' };
import enTasks from './en/tasks.json' with { type: 'json' };
import lvCommon from './lv/common.json' with { type: 'json' };
import lvTasks from './lv/tasks.json' with { type: 'json' };
import nlCommon from './nl/common.json' with { type: 'json' };
import nlTasks from './nl/tasks.json' with { type: 'json' };
import roCommon from './ro/common.json' with { type: 'json' };
import roTasks from './ro/tasks.json' with { type: 'json' };
import ruCommon from './ru/common.json' with { type: 'json' };
import ruTasks from './ru/tasks.json' with { type: 'json' };
import ukCommon from './uk/common.json' with { type: 'json' };
import ukTasks from './uk/tasks.json' with { type: 'json' };

export const NAMESPACES = ['common', 'tasks'] as const;
export type Namespace = (typeof NAMESPACES)[number];

export type Catalog = Record<string, unknown>;
export type LocaleBundle = Record<Namespace, Catalog>;

/**
 * All catalogs, bundled. The whole set is small (a few KB per language), so unlike a web
 * app with hundreds of screens there is no need for per-language chunks yet.
 */
export const resources: Record<Locale, LocaleBundle> = {
  lv: { common: lvCommon, tasks: lvTasks },
  en: { common: enCommon, tasks: enTasks },
  ru: { common: ruCommon, tasks: ruTasks },
  uk: { common: ukCommon, tasks: ukTasks },
  ro: { common: roCommon, tasks: roTasks },
  nl: { common: nlCommon, tasks: nlTasks },
};

export * from './units.js';
