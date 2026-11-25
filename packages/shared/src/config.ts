/** The single place the product name lives. UI strings interpolate it as {appName}. */
export const APP_NAME = 'OvoProject';

export const SUPPORTED_LOCALES = ['lv', 'en', 'ru', 'uk', 'ro', 'nl'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
/** Languages' own names, shown in language pickers (never translated). */
export const LOCALE_NAMES: Record<Locale, string> = {
  lv: 'Latviešu',
  en: 'English',
  ru: 'Русский',
  uk: 'Українська',
  ro: 'Română',
  nl: 'Nederlands',
};
export const DEFAULT_LOCALE: Locale = 'lv';
export const FALLBACK_LOCALE: Locale = 'en';

/** BCP 47 tags used for `Intl` formatting; English uses British conventions (day-first, 24 h). */
export const LOCALE_TAGS: Record<Locale, string> = {
  lv: 'lv-LV',
  en: 'en-GB',
  ru: 'ru-RU',
  uk: 'uk-UA',
  ro: 'ro-RO',
  nl: 'nl-NL',
};

/** Native project file extension. */
export const NATIVE_EXTENSION = 'ovoproj';
/** File extensions the file bridge (MPXJ) can open. */
export const BRIDGE_EXTENSIONS = ['mpp', 'mpt', 'xml', 'mpx'] as const;

/** Current client version shipped with every platform bundle (bumped per release). */
export const CLIENT_VERSION = '0.1.0';

export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);

/** Language tags that should resolve to a shipped locale although their primary subtag differs. */
const ALIASES: Record<string, Locale> = { mo: 'ro' };

/**
 * Pick the UI language: the stored choice wins, then the first system language whose
 * primary subtag is shipped (`ru-RU` -> `ru`), then the product default.
 */
export const detectLocale = (stored: string | null | undefined, languages: readonly string[] = []): Locale => {
  if (isLocale(stored)) return stored;
  for (const lang of languages) {
    const primary = lang.trim().toLowerCase().split(/[-_]/)[0] ?? '';
    const candidate = ALIASES[primary] ?? primary;
    if (isLocale(candidate)) return candidate;
  }
  return DEFAULT_LOCALE;
};
